"""Health check endpoint."""

from flask import Blueprint, Response, current_app, jsonify

from app.errors import get_request_id
from app.services.ai_triage import get_ai_triage_service

health_bp = Blueprint("health", __name__)


@health_bp.get("/api/health")
def health_check() -> tuple[Response, int]:
    """Return service health and Gemini AI configuration status."""
    ai_configured = bool(current_app.config.get("GEMINI_API_KEY")) or (
        get_ai_triage_service().is_configured()
    )
    return (
        jsonify(
            {
                "status": "ok",
                "ai_provider": "gemini",
                "ai_configured": ai_configured,
                "request_id": get_request_id(),
            }
        ),
        200,
    )
