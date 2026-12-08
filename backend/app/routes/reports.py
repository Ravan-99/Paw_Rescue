"""Animal rescue report endpoints (create, list, detail, nearby dispatch, accept)."""

import logging
from typing import Any

from flask import Blueprint, Response, current_app, g, jsonify, request

from app.auth import authenticate_request, require_auth, require_role
from app.errors import APIError, get_request_id
from app.schemas.ai_brief import AIRescueBrief
from app.schemas.common import ConditionType, GeoPoint, ReportStatus
from app.schemas.reports import (
    AIFeedbackRequest,
    AITriageSuggestion,
    AssignedVolunteerPublicInfo,
    CreateReportRequest,
    CreateReportResponse,
    DuplicateCandidate,
    LiveLocationUpdateRequest,
    LiveLocationUpdateResponse,
    LiveStateResponse,
    PaginatedReports,
    PublicReportSummary,
    ReleaseCaseRequest,
    ReleaseCaseResponse,
    UpdateStatusRequest,
    VolunteerLiveLocationSnapshot,
    VolunteerReportDetail,
)
from app.services.ai_triage import build_manual_fallback_brief, get_ai_triage_service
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
    species: str | None,
    condition: str,
    description: str | None,
) -> AIRescueBrief:
    """Attempt Gemini AI triage on a stored image, falling back to manual triage brief."""
    fallback = build_manual_fallback_brief(
        species=species,
        condition=condition,
        description=description,
    )
    if not run_ai_triage or not storage_path:
        return fallback

    image_bytes = get_supabase_client().download_storage_object(storage_path)
    if not image_bytes:
        return fallback

    try:
        validate_image_bytes(image_bytes)
        return get_ai_triage_service().analyze_image(
            image_bytes,
            species=species,
            condition=condition,
            description=description,
        )
    except APIError as exc:
        logger.warning("Stored image failed validation during report triage: %s", exc.message)
        return fallback
    except Exception as exc:
        logger.warning("Unexpected AI triage failure during report creation: %s", exc)
        return fallback


@reports_bp.post("/api/reports")
@require_auth
def create_report() -> tuple[Response, int]:
    """Create a new animal rescue report with coarse public location and AI Rescue Brief."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = CreateReportRequest.model_validate(payload)
    user = g.current_user
    storage_path: str | None = None
    if body.storage_path is not None:
        storage_path = _validate_storage_path_ownership(body.storage_path, user.id)

    supabase = get_supabase_client()

    brief = _run_optional_triage(
        run_ai_triage=body.run_ai_triage,
        storage_path=storage_path,
        species=body.species,
        condition=body.condition.value,
        description=body.description,
    )

    # Never overwrite the reporter's chosen species
    persisted_species = body.species
    if not persisted_species and brief.animal_detected:
        vis = (brief.species_visible or "").strip()
        if vis and vis.lower() not in {"unclear", "none", "unknown"}:
            persisted_species = vis

    raw_candidates: list[dict[str, Any]] = []
    if persisted_species:
        raw_candidates = supabase.find_duplicate_candidates_v2(
            lat=body.location.lat,
            lng=body.location.lng,
            species=persisted_species,
            radius_meters=float(current_app.config.get("DUPLICATE_RADIUS_METERS", 150.0)),
            window_hours=int(current_app.config.get("DUPLICATE_WINDOW_HOURS", 6)),
        )

    brief_dict = brief.model_dump()
    persisted = supabase.create_report_atomic(
        reporter_id=user.id,
        condition=body.condition.value,
        lat=body.location.lat,
        lng=body.location.lng,
        description=body.description,
        species=persisted_species,
        severity=brief.urgency,
        ai_confidence=brief.confidence,
        is_ai_suggestion=True,
        address_label=body.address_label,
        storage_path=storage_path,
        ai_rescue_brief=brief_dict,
    )
    report_id = str(persisted["id"])

    if raw_candidates:
        supabase.insert_duplicate_links(
            report_id=report_id,
            candidates=raw_candidates,
        )

    # Trigger escalation/alert check for overdue unaccepted reports (best-effort)
    try:
        supabase.escalate_unaccepted_reports(
            timeout_minutes=int(current_app.config.get("ESCALATION_TIMEOUT_MINUTES", 10)),
            escalation_radius_km=float(current_app.config.get("ESCALATION_RADIUS_KM", 15.0)),
        )
    except Exception as exc:
        logger.warning("Post-commit escalation check failed: %s", exc)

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
        ai_rescue_brief=persisted.get("ai_rescue_brief") or brief_dict,
        coarse_location=GeoPoint.model_validate(coarse),
        address_label=persisted.get("address_label"),
        status=ReportStatus(persisted.get("status", ReportStatus.PENDING.value)),
        image_urls=image_urls,
        escalated_at=(
            str(persisted["escalated_at"]) if persisted.get("escalated_at") is not None else None
        ),
        alert_radius_km=(
            float(persisted["alert_radius_km"])
            if persisted.get("alert_radius_km") is not None
            else None
        ),
        created_at=str(persisted["created_at"]),
    )

    candidates = [DuplicateCandidate.model_validate(c) for c in raw_candidates]
    suggestion = AITriageSuggestion(
        is_ai_suggestion=True,
        model_status=brief.model_status,
        animal_detected=brief.animal_detected,
        species=persisted_species,
        species_confidence=brief.confidence,
        condition=body.condition,
        condition_confidence=brief.confidence,
        severity=brief.urgency,
        duplicate_candidates=candidates,
    )

    response = CreateReportResponse(
        report=summary,
        ai_rescue_brief=brief,
        ai_triage=suggestion,
        duplicate_candidates=candidates,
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
        ai_rescue_brief=row.get("ai_rescue_brief"),
        coarse_location=GeoPoint.model_validate(row["coarse_location"]),
        address_label=row.get("address_label"),
        status=ReportStatus(row["status"]),
        image_urls=row.get("image_urls") or [],
        escalated_at=(
            str(row["escalated_at"]) if row.get("escalated_at") is not None else None
        ),
        alert_radius_km=(
            float(row["alert_radius_km"]) if row.get("alert_radius_km") is not None else None
        ),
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
        ai_rescue_brief=row.get("ai_rescue_brief"),
        coarse_location=GeoPoint.model_validate(row["coarse_location"]),
        exact_location=GeoPoint.model_validate(row["exact_location"]),
        address_label=row.get("address_label"),
        status=ReportStatus(row["status"]),
        image_urls=row.get("image_urls") or [],
        escalated_at=(
            str(row["escalated_at"]) if row.get("escalated_at") is not None else None
        ),
        alert_radius_km=(
            float(row["alert_radius_km"]) if row.get("alert_radius_km") is not None else None
        ),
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

    supabase.escalate_unaccepted_reports(
        timeout_minutes=int(current_app.config.get("ESCALATION_TIMEOUT_MINUTES", 10)),
        escalation_radius_km=float(current_app.config.get("ESCALATION_RADIUS_KM", 15.0)),
    )
    rows = supabase.get_nearby_reports(lat=point.lat, lng=point.lng, radius_km=radius_km)
    items = [_to_volunteer_detail(row).model_dump() for row in rows]
    return jsonify({"items": items, "request_id": get_request_id()}), 200


@reports_bp.get("/api/my-reports")
@require_auth
def list_my_reports() -> tuple[Response, int]:
    """List reports submitted by the currently authenticated citizen."""
    page = _parse_int_query_param("page", default=1, minimum=1)
    per_page = _parse_int_query_param("per_page", default=20, minimum=1, maximum=100)
    rows, total = get_supabase_client().list_my_reports(
        reporter_id=g.current_user.id,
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


@reports_bp.get("/api/my-cases")
@require_role("volunteer", "organization", "admin")
def list_my_cases() -> tuple[Response, int]:
    """List rescue cases accepted by the currently authenticated verified rescuer."""
    supabase = get_supabase_client()
    _ensure_verified_rescuer(supabase, g.current_user.id)

    page = _parse_int_query_param("page", default=1, minimum=1)
    per_page = _parse_int_query_param("per_page", default=20, minimum=1, maximum=100)
    rows, total = supabase.list_my_cases(
        volunteer_id=g.current_user.id,
        page=page,
        per_page=per_page,
    )
    items = [_to_volunteer_detail(row).model_dump() for row in rows]
    return (
        jsonify(
            {
                "items": items,
                "page": page,
                "per_page": per_page,
                "total": total,
                "request_id": get_request_id(),
            }
        ),
        200,
    )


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
@require_role("volunteer", "organization")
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
@require_role("volunteer", "organization")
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
@require_role("volunteer", "organization")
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


@reports_bp.post("/api/reports/<report_id>/live-location")
@require_role("volunteer", "organization")
def update_live_location(report_id: str) -> tuple[Response, int]:
    """Persist the assigned volunteer's latest live coordinates for an active case."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = LiveLocationUpdateRequest.model_validate(payload)
    supabase = get_supabase_client()
    snapshot = supabase.upsert_volunteer_live_location(
        case_id=report_id,
        volunteer_id=g.current_user.id,
        lat=body.lat,
        lng=body.lng,
        heading=body.heading,
        speed=body.speed,
        accuracy=body.accuracy,
        transport_mode=body.transport_mode,
        is_paused=body.is_paused,
        arrived=body.arrived,
        client_ts=body.client_ts.isoformat() if body.client_ts is not None else None,
    )
    response = LiveLocationUpdateResponse(
        live_location=VolunteerLiveLocationSnapshot.model_validate(snapshot),
        request_id=get_request_id(),
    )
    res = jsonify(response.model_dump())
    res.headers["Cache-Control"] = "no-store"
    return res, 200


@reports_bp.get("/api/reports/<report_id>/live-state")
@require_auth
def get_report_live_state(report_id: str) -> tuple[Response, int]:
    """Fetch participant-authorized live tracking state for a rescue case."""
    supabase = get_supabase_client()
    row = supabase.get_report_by_id(report_id)
    if row is None:
        raise APIError("REPORT_NOT_FOUND", "Report not found", 404)

    assigned = supabase.get_assigned_volunteer_info(report_id)
    assigned_volunteer_id = assigned["id"] if assigned else None

    user = g.current_user
    is_admin = user.role == "admin"
    is_reporter = bool(row.get("reporter_id")) and row["reporter_id"] == user.id
    is_assigned_volunteer = bool(assigned_volunteer_id) and assigned_volunteer_id == user.id

    if not (is_admin or is_reporter or is_assigned_volunteer):
        raise APIError(
            "FORBIDDEN",
            "Only the case reporter, assigned volunteer, or admin can view live tracking",
            403,
        )

    status_val = str(row["status"])
    live_location_raw = (
        supabase.get_volunteer_live_location(report_id)
        if status_val in ("Accepted", "In Progress")
        else None
    )
    if (
        live_location_raw is not None
        and assigned_volunteer_id
        and str(live_location_raw.get("volunteer_id")) != str(assigned_volunteer_id)
    ):
        live_location_raw = None

    exact_location = (
        GeoPoint.model_validate(row["exact_location"])
        if (is_assigned_volunteer or is_admin) and row.get("exact_location") is not None
        else None
    )

    assigned_info = (
        AssignedVolunteerPublicInfo.model_validate(assigned)
        if assigned is not None
        else None
    )
    live_snapshot = (
        VolunteerLiveLocationSnapshot.model_validate(live_location_raw)
        if live_location_raw is not None
        else None
    )

    response = LiveStateResponse(
        report_id=str(row["id"]),
        status=ReportStatus(status_val),
        coarse_location=GeoPoint.model_validate(row["coarse_location"]),
        exact_location=exact_location,
        assigned_volunteer=assigned_info,
        live_location=live_snapshot,
        request_id=get_request_id(),
    )
    res = jsonify(response.model_dump())
    res.headers["Cache-Control"] = "no-store"
    return res, 200


@reports_bp.post("/api/reports/<report_id>/release")
@require_role("volunteer", "organization")
def release_report(report_id: str) -> tuple[Response, int]:
    """Release an accepted or in-progress case back to Pending and clear live location."""
    raw_body = request.get_data(as_text=True)
    if raw_body and raw_body.strip():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)
    else:
        payload = {}

    body = ReleaseCaseRequest.model_validate(payload)
    released = get_supabase_client().release_report(
        report_id=report_id,
        volunteer_id=g.current_user.id,
        reason=body.reason,
    )
    response = ReleaseCaseResponse(
        id=str(released["id"]),
        status=ReportStatus(released["status"]),
        request_id=get_request_id(),
    )
    res = jsonify(response.model_dump())
    res.headers["Cache-Control"] = "no-store"
    return res, 200
