"""AI triage endpoint for uploaded animal images."""

from flask import Blueprint, Response, jsonify, request

from app.auth import require_auth
from app.errors import APIError
from app.schemas.common import GeoPoint
from app.schemas.reports import AITriageSuggestion, DuplicateCandidate
from app.services.ai_triage import get_ai_triage_service
from app.services.image_validation import validate_image_bytes
from app.services.supabase_client import get_supabase_client

triage_bp = Blueprint("triage", __name__)

_ALLOWED_MIME_FORMATS: dict[str, str] = {
    "image/jpeg": "jpeg",
    "image/jpg": "jpeg",
    "image/png": "png",
    "image/webp": "webp",
}


def _parse_optional_coordinates() -> tuple[float | None, float | None]:
    lat_raw = request.form.get("lat")
    lng_raw = request.form.get("lng")
    if not lat_raw and not lng_raw:
        return None, None
    if not lat_raw or not lng_raw:
        raise APIError("VALIDATION_ERROR", "Both lat and lng must be provided together", 400)
    try:
        lat = float(lat_raw)
        lng = float(lng_raw)
    except ValueError as exc:
        raise APIError("VALIDATION_ERROR", "Invalid lat/lng coordinate format", 400) from exc

    point = GeoPoint(lat=lat, lng=lng)
    return point.lat, point.lng


@triage_bp.post("/api/triage")
@require_auth
def run_triage() -> tuple[Response, int]:
    """Validate an uploaded image and return an advisory AITriageSuggestion."""
    uploaded = request.files.get("image")
    if uploaded is None:
        raise APIError("VALIDATION_ERROR", "Missing 'image' file in multipart form data", 400)

    mimetype = (uploaded.mimetype or "").strip().lower()
    expected_format = _ALLOWED_MIME_FORMATS.get(mimetype)
    if expected_format is None:
        raise APIError(
            "INVALID_IMAGE",
            "Unsupported or missing image MIME type. Allowed: image/jpeg, image/png, image/webp.",
            400,
        )

    image_bytes = uploaded.read()
    if not image_bytes:
        raise APIError("VALIDATION_ERROR", "Uploaded 'image' file is empty", 400)

    detected_format = validate_image_bytes(image_bytes)
    if detected_format != expected_format:
        raise APIError(
            "INVALID_IMAGE",
            f"Image MIME type '{mimetype}' does not match detected format '{detected_format}'.",
            400,
        )

    lat, lng = _parse_optional_coordinates()

    raw_result = get_ai_triage_service().analyze_image(image_bytes)
    embedding = raw_result.get("embedding")

    candidates: list[DuplicateCandidate] = []
    if embedding and lat is not None and lng is not None:
        raw_candidates = get_supabase_client().find_duplicate_candidates(
            embedding=embedding,
            lat=lat,
            lng=lng,
        )
        candidates = [DuplicateCandidate.model_validate(item) for item in raw_candidates]

    suggestion = AITriageSuggestion(
        is_ai_suggestion=True,
        model_status=raw_result.get("model_status", "degraded_manual_triage"),
        animal_detected=raw_result.get("animal_detected"),
        species=raw_result.get("species"),
        species_confidence=raw_result.get("species_confidence"),
        condition=raw_result.get("condition"),
        condition_confidence=raw_result.get("condition_confidence"),
        severity=raw_result.get("severity"),
        duplicate_candidates=candidates,
    )
    return jsonify(suggestion.model_dump()), 200
