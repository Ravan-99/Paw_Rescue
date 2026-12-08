"""Volunteer registration, availability, and admin verification endpoints."""

from flask import Blueprint, Response, g, jsonify, request

from app.auth import require_auth, require_role
from app.errors import APIError, get_request_id
from app.schemas.reports import (
    VerifyVolunteerRequest,
    VolunteerAvailabilityRequest,
    VolunteerRegisterRequest,
)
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
        area=body.area,
        proof_note=body.proof_note,
        language=body.language,
    )
    return jsonify({"profile": profile, "request_id": get_request_id()}), 201


@volunteers_bp.get("/api/volunteers/availability")
@require_role("volunteer", "organization", "admin")
def get_availability() -> tuple[Response, int]:
    """Return the authenticated volunteer's current verification and duty state."""
    profile = get_supabase_client().get_volunteer_profile(user_id=g.current_user.id)
    return jsonify({"profile": profile, "request_id": get_request_id()}), 200


@volunteers_bp.patch("/api/volunteers/availability")
@require_role("volunteer", "organization", "admin")
def update_availability() -> tuple[Response, int]:
    """Update the authenticated volunteer's on-duty status and optional location."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise APIError("VALIDATION_ERROR", "Request body must be a JSON object", 400)

    body = VolunteerAvailabilityRequest.model_validate(payload)
    profile = get_supabase_client().update_volunteer_availability(
        user_id=g.current_user.id,
        is_on_duty=body.is_on_duty,
        share_location=body.share_location,
        lat=body.lat,
        lng=body.lng,
    )
    return jsonify({"profile": profile, "request_id": get_request_id()}), 200


@volunteers_bp.get("/api/admin/volunteers")
@require_role("admin")
def list_volunteers() -> tuple[Response, int]:
    """List volunteer and organization profiles for admin verification review."""
    status = request.args.get("status")
    if status is not None and status not in {"pending", "verified", "all"}:
        raise APIError(
            "VALIDATION_ERROR",
            "Query parameter 'status' must be 'pending', 'verified', or 'all'",
            400,
        )
    status_filter = None if status in {None, "all"} else status
    items = get_supabase_client().list_volunteers(status=status_filter)
    return jsonify({"items": items, "request_id": get_request_id()}), 200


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


@volunteers_bp.delete("/api/admin/volunteers/<profile_id>")
@require_role("admin")
def remove_volunteer(profile_id: str) -> tuple[Response, int]:
    """Remove/revoke a volunteer or organization from the volunteer roster (admin only)."""
    profile = get_supabase_client().remove_volunteer(profile_id=profile_id)
    return jsonify({"profile": profile, "removed": True, "request_id": get_request_id()}), 200
