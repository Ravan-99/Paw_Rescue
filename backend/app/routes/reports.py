"""Animal rescue report endpoints (create, list, detail, nearby dispatch, accept)."""

import logging
from typing import Any

from flask import Blueprint, Response, g, jsonify, request

from app.auth import authenticate_request, require_auth, require_role
from app.errors import APIError, get_request_id
from app.schemas.common import ConditionType, GeoPoint, ReportStatus
from app.schemas.reports import (
    AIFeedbackRequest,
    AITriageSuggestion,
    CreateReportRequest,
    CreateReportResponse,
    DuplicateCandidate,
    PaginatedReports,
    PublicReportSummary,
    UpdateStatusRequest,
    VolunteerReportDetail,
)
from app.services.ai_triage import get_ai_triage_service
from app.services.image_validation import validate_image_bytes
from app.services.supabase_client import SupabaseClient, get_supabase_client

logger = logging.getLogger(__name__)

reports_bp = Blueprint("reports", __name__)


def _validate_storage_path_ownership(storage_path: str, user_id: str) -> str:
    """Ensure a client-supplied storage_path belongs to the authenticated user."""
    normalized = storage_path.strip()
    prefix = f"{user_id}/"
    if (
        not normalized
        or normalized.startswith("/")
        or "\\" in normalized
        or ".." in normalized
        or not normalized.startswith(prefix)
        or len(normalized) <= len(prefix)
    ):
        raise APIError("FORBIDDEN", "storage_path must belong to the authenticated user", 403)
    return normalized


def _run_optional_triage(
    *,
    run_ai_triage: bool,
    storage_path: str | None,
) -> tuple[dict[str, Any], list[float] | None]:
    """Attempt AI triage on a stored image, falling back to degraded manual triage."""
    fallback: dict[str, Any] = {
        "is_ai_suggestion": True,
        "model_status": "degraded_manual_triage",
        "animal_detected": None,
        "species": None,
        "species_confidence": None,
        "condition": None,
        "condition_confidence": None,
        "severity": None,
    }
    if not run_ai_triage or not storage_path:
        return fallback, None

    image_bytes = get_supabase_client().download_storage_object(storage_path)
    if not image_bytes:
        return fallback, None

    try:
        validate_image_bytes(image_bytes)
        raw_result = get_ai_triage_service().analyze_image(image_bytes)
    except APIError as exc:
        logger.warning("Stored image failed validation during report triage: %s", exc.message)
        return fallback, None
    except Exception as exc:
        logger.warning("Unexpected AI triage failure during report creation: %s", exc)
        return fallback, None

    embedding = raw_result.get("embedding")
    return raw_result, embedding if isinstance(embedding, list) else None


@reports_bp.post("/api/reports")
@require_auth
def create_report() -> tuple[Response, int]:
    """Create a new animal rescue report with coarse public location and AI suggestion."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = CreateReportRequest.model_validate(payload)
    user = g.current_user
    storage_path: str | None = None
    if body.storage_path is not None:
        storage_path = _validate_storage_path_ownership(body.storage_path, user.id)

    supabase = get_supabase_client()

    raw_ai, embedding = _run_optional_triage(
        run_ai_triage=body.run_ai_triage,
        storage_path=storage_path,
    )

    raw_candidates: list[dict[str, Any]] = []
    if embedding:
        raw_candidates = supabase.find_duplicate_candidates(
            embedding=embedding,
            lat=body.location.lat,
            lng=body.location.lng,
        )

    ai_confidence = raw_ai.get("condition_confidence")
    if ai_confidence is None:
        ai_confidence = raw_ai.get("species_confidence")

    persisted = supabase.create_report_atomic(
        reporter_id=user.id,
        condition=body.condition.value,
        lat=body.location.lat,
        lng=body.location.lng,
        description=body.description,
        species=raw_ai.get("species"),
        severity=raw_ai.get("severity"),
        ai_confidence=ai_confidence,
        is_ai_suggestion=True,
        address_label=body.address_label,
        storage_path=storage_path,
        embedding=embedding,
    )
    report_id = str(persisted["id"])

    if raw_candidates:
        supabase.insert_duplicate_links(
            report_id=report_id,
            candidates=raw_candidates,
        )

    coarse = persisted.get("coarse_location") or {}
    persisted_images = persisted.get("image_urls")
    image_urls = (
        persisted_images
        if isinstance(persisted_images, list)
        else ([storage_path] if storage_path else [])
    )
    summary = PublicReportSummary(
        id=report_id,
        description=persisted.get("description"),
        species=persisted.get("species"),
        condition=body.condition,
        severity=persisted.get("severity"),
        ai_confidence=persisted.get("ai_confidence"),
        is_ai_suggestion=bool(persisted.get("is_ai_suggestion", True)),
        coarse_location=GeoPoint.model_validate(coarse),
        address_label=persisted.get("address_label"),
        status=ReportStatus(persisted.get("status", ReportStatus.PENDING.value)),
        image_urls=image_urls,
        created_at=str(persisted["created_at"]),
    )

    suggestion = AITriageSuggestion(
        is_ai_suggestion=True,
        model_status=raw_ai.get("model_status", "degraded_manual_triage"),
        animal_detected=raw_ai.get("animal_detected"),
        species=raw_ai.get("species"),
        species_confidence=raw_ai.get("species_confidence"),
        condition=raw_ai.get("condition"),
        condition_confidence=raw_ai.get("condition_confidence"),
        severity=raw_ai.get("severity"),
        duplicate_candidates=[DuplicateCandidate.model_validate(c) for c in raw_candidates],
    )

    response = CreateReportResponse(
        report=summary,
        ai_triage=suggestion,
        request_id=get_request_id(),
    )
    return jsonify(response.model_dump()), 201


def _parse_int_query_param(
    name: str,
    default: int,
    minimum: int,
    maximum: int | None = None,
) -> int:
    raw = request.args.get(name)
    if raw is None or raw == "":
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise APIError(
            "VALIDATION_ERROR",
            f"Query parameter '{name}' must be an integer",
            400,
        ) from exc
    if value < minimum or (maximum is not None and value > maximum):
        raise APIError("VALIDATION_ERROR", f"Query parameter '{name}' is out of range", 400)
    return value


def _parse_required_geo_query() -> GeoPoint:
    lat_raw = request.args.get("lat")
    lng_raw = request.args.get("lng")
    if lat_raw is None or lng_raw is None or lat_raw == "" or lng_raw == "":
        raise APIError("VALIDATION_ERROR", "Query parameters 'lat' and 'lng' are required", 400)
    try:
        lat = float(lat_raw)
        lng = float(lng_raw)
    except ValueError as exc:
        raise APIError("VALIDATION_ERROR", "Invalid 'lat' or 'lng' coordinate format", 400) from exc
    return GeoPoint(lat=lat, lng=lng)


def _ensure_verified_rescuer(supabase: SupabaseClient, user_id: str) -> None:
    if not supabase.is_user_verified_rescuer(user_id):
        raise APIError(
            "FORBIDDEN",
            "Verified volunteer, organization, or admin status required",
            403,
        )


def _to_public_summary(row: dict[str, Any]) -> PublicReportSummary:
    return PublicReportSummary(
        id=str(row["id"]),
        description=row.get("description"),
        species=row.get("species"),
        condition=ConditionType(row["condition"]),
        severity=row.get("severity"),
        ai_confidence=row.get("ai_confidence"),
        is_ai_suggestion=bool(row.get("is_ai_suggestion", True)),
        coarse_location=GeoPoint.model_validate(row["coarse_location"]),
        address_label=row.get("address_label"),
        status=ReportStatus(row["status"]),
        image_urls=row.get("image_urls") or [],
        created_at=str(row["created_at"]),
    )


def _to_volunteer_detail(row: dict[str, Any]) -> VolunteerReportDetail:
    return VolunteerReportDetail(
        id=str(row["id"]),
        description=row.get("description"),
        species=row.get("species"),
        condition=ConditionType(row["condition"]),
        severity=row.get("severity"),
        ai_confidence=row.get("ai_confidence"),
        is_ai_suggestion=bool(row.get("is_ai_suggestion", True)),
        coarse_location=GeoPoint.model_validate(row["coarse_location"]),
        exact_location=GeoPoint.model_validate(row["exact_location"]),
        address_label=row.get("address_label"),
        status=ReportStatus(row["status"]),
        image_urls=row.get("image_urls") or [],
        created_at=str(row["created_at"]),
        distance_km=row.get("distance_km"),
        priority_score=row.get("priority_score"),
        duplicate_candidates=[
            DuplicateCandidate.model_validate(c)
            for c in (row.get("duplicate_candidates") or [])
        ],
    )


@reports_bp.get("/api/reports")
def list_reports() -> tuple[Response, int]:
    """List paginated public reports with coarse locations only."""
    status_raw = request.args.get("status")
    status_val: str | None = None
    if status_raw:
        try:
            status_val = ReportStatus(status_raw).value
        except ValueError as exc:
            raise APIError("VALIDATION_ERROR", "Invalid 'status' filter", 400) from exc

    page = _parse_int_query_param("page", default=1, minimum=1)
    per_page = _parse_int_query_param("per_page", default=20, minimum=1, maximum=100)

    rows, total = get_supabase_client().list_public_reports(
        status=status_val,
        page=page,
        per_page=per_page,
    )
    items = [_to_public_summary(row) for row in rows]
    payload = PaginatedReports(
        items=items,
        page=page,
        per_page=per_page,
        total=total,
        request_id=get_request_id(),
    )
    return jsonify(payload.model_dump()), 200


@reports_bp.get("/api/reports/nearby")
@require_role("volunteer", "organization", "admin")
def list_nearby_reports() -> tuple[Response, int]:
    """List nearby reports with exact coordinates for verified rescuers, ranked by S_ij."""
    supabase = get_supabase_client()
    _ensure_verified_rescuer(supabase, g.current_user.id)

    point = _parse_required_geo_query()
    radius_raw = request.args.get("radius_km")
    if radius_raw is None or radius_raw == "":
        radius_km = 10.0
    else:
        try:
            radius_km = float(radius_raw)
        except ValueError as exc:
            raise APIError(
                "VALIDATION_ERROR",
                "Query parameter 'radius_km' must be a number",
                400,
            ) from exc
        if radius_km <= 0.0 or radius_km > 100.0:
            raise APIError(
                "VALIDATION_ERROR",
                "Query parameter 'radius_km' must be between 0 and 100",
                400,
            )

    rows = supabase.get_nearby_reports(lat=point.lat, lng=point.lng, radius_km=radius_km)
    items = [_to_volunteer_detail(row).model_dump() for row in rows]
    return jsonify({"items": items, "request_id": get_request_id()}), 200


@reports_bp.get("/api/reports/<report_id>")
def get_report_detail(report_id: str) -> tuple[Response, int]:
    """Get a single report; exact_location is exposed only to verified rescuers or the reporter."""
    user = authenticate_request() if request.headers.get("Authorization") else None

    supabase = get_supabase_client()
    row = supabase.get_report_by_id(report_id)
    if row is None:
        raise APIError("REPORT_NOT_FOUND", "Report not found", 404)

    is_privileged = False
    if user is not None:
        if row.get("reporter_id") and user.id == row["reporter_id"]:
            is_privileged = True
        elif user.role in ("volunteer", "organization", "admin"):
            is_privileged = supabase.is_user_verified_rescuer(user.id)

    if is_privileged and row.get("exact_location") is not None:
        report_payload = _to_volunteer_detail(row).model_dump()
    else:
        report_payload = _to_public_summary(row).model_dump()

    return jsonify({"report": report_payload, "request_id": get_request_id()}), 200


@reports_bp.post("/api/reports/<report_id>/accept")
@require_role("volunteer", "organization", "admin")
def accept_report(report_id: str) -> tuple[Response, int]:
    """Atomically accept a Pending rescue report as a verified rescuer."""
    supabase = get_supabase_client()
    _ensure_verified_rescuer(supabase, g.current_user.id)

    accepted = supabase.accept_report(
        report_id=report_id,
        volunteer_id=g.current_user.id,
    )
    return jsonify(
        {
            "id": accepted["id"],
            "status": accepted["status"],
            "request_id": get_request_id(),
        }
    ), 200


@reports_bp.patch("/api/reports/<report_id>/status")
@require_role("volunteer", "organization", "admin")
def update_report_status(report_id: str) -> tuple[Response, int]:
    """Update a report's lifecycle status as a verified rescuer."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = UpdateStatusRequest.model_validate(payload)
    supabase = get_supabase_client()
    _ensure_verified_rescuer(supabase, g.current_user.id)

    updated = supabase.update_report_status(
        report_id=report_id,
        new_status=body.status.value,
        changed_by=g.current_user.id,
        note=body.note,
    )
    return jsonify(
        {
            "id": updated["id"],
            "old_status": updated.get("old_status"),
            "status": updated["new_status"],
            "request_id": get_request_id(),
        }
    ), 200


@reports_bp.post("/api/reports/<report_id>/ai-feedback")
@require_role("volunteer", "organization", "admin")
def submit_ai_feedback(report_id: str) -> tuple[Response, int]:
    """Record volunteer confirmation or override of an AI triage suggestion."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = AIFeedbackRequest.model_validate(payload)
    supabase = get_supabase_client()
    _ensure_verified_rescuer(supabase, g.current_user.id)

    feedback = supabase.insert_ai_feedback(
        report_id=report_id,
        field=body.field,
        ai_value=body.ai_value,
        human_value=body.human_value,
        volunteer_id=g.current_user.id,
    )
    return jsonify({"feedback": feedback, "request_id": get_request_id()}), 201
