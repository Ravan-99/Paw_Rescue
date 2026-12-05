"""Duplicate report confirmation (merge/unmerge) endpoints."""

from flask import Blueprint, Response, g, jsonify, request

from app.auth import require_role
from app.errors import APIError, get_request_id
from app.schemas.reports import DuplicateConfirmRequest
from app.services.supabase_client import get_supabase_client

duplicates_bp = Blueprint("duplicates", __name__)


@duplicates_bp.post("/api/duplicates/<report_id>/confirm")
@require_role("volunteer", "organization", "admin")
def confirm_duplicate(report_id: str) -> tuple[Response, int]:
    """Merge or unmerge a duplicate report link as a verified rescuer."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = DuplicateConfirmRequest.model_validate(payload)
    supabase = get_supabase_client()
    if not supabase.is_user_verified_rescuer(g.current_user.id):
        raise APIError(
            "FORBIDDEN",
            "Verified volunteer, organization, or admin status required",
            403,
        )

    result = supabase.confirm_duplicate(
        report_id=report_id,
        duplicate_of=body.duplicate_of,
        action=body.action,
        volunteer_id=g.current_user.id,
    )
    return jsonify({**result, "request_id": get_request_id()}), 200
