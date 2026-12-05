"""Volunteer registration and admin verification endpoints."""

from flask import Blueprint, Response, g, jsonify, request

from app.auth import require_auth, require_role
from app.errors import APIError, get_request_id
from app.schemas.reports import VerifyVolunteerRequest, VolunteerRegisterRequest
from app.services.supabase_client import get_supabase_client

volunteers_bp = Blueprint("volunteers", __name__)


@volunteers_bp.post("/api/volunteers/register")
@require_auth
def register_volunteer() -> tuple[Response, int]:
    """Register the authenticated user as a volunteer or organization (pending verification)."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = VolunteerRegisterRequest.model_validate(payload)
    profile = get_supabase_client().register_volunteer(
        user_id=g.current_user.id,
        role=body.role,
        full_name=body.full_name,
        phone=body.phone,
        organization_name=body.organization_name,
        language=body.language,
    )
    return jsonify({"profile": profile, "request_id": get_request_id()}), 201


@volunteers_bp.patch("/api/admin/volunteers/<profile_id>/verify")
@require_role("admin")
def verify_volunteer(profile_id: str) -> tuple[Response, int]:
    """Verify or unverify a volunteer or organization profile (admin only)."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = VerifyVolunteerRequest.model_validate(payload)
    profile = get_supabase_client().verify_volunteer(
        profile_id=profile_id,
        is_verified=body.is_verified,
    )
    return jsonify({"profile": profile, "request_id": get_request_id()}), 200
