"""Health check endpoint."""

from flask import Blueprint, Response, current_app, jsonify

from app.errors import get_request_id
from app.services.ai_triage import get_ai_triage_service

health_bp = Blueprint("health", __name__)


@health_bp.get("/api/health")
def health_check() -> tuple[Response, int]:
    """Return service health and AI model load status."""
    ai_loaded = bool(current_app.config.get("AI_LOADED", False)) or (
        get_ai_triage_service().is_loaded()
    )
    return (
        jsonify(
            {
                "status": "ok",
                "ai_loaded": ai_loaded,
                "request_id": get_request_id(),
            }
        ),
        200,
    )
