"""Animal rescue report creation endpoint."""

import logging
from typing import Any

from flask import Blueprint, Response, g, jsonify, request

from app.auth import require_auth
from app.errors import APIError, get_request_id
from app.schemas.common import GeoPoint, ReportStatus
from app.schemas.reports import (
    AITriageSuggestion,
    CreateReportRequest,
    CreateReportResponse,
    DuplicateCandidate,
    PublicReportSummary,
)
from app.services.ai_triage import get_ai_triage_service
from app.services.image_validation import validate_image_bytes
from app.services.supabase_client import get_supabase_client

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
