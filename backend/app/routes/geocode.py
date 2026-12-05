"""Rate-limited and cached Nominatim reverse-geocoding proxy endpoint."""

import logging
import threading
import time

import httpx
from flask import Blueprint, Response, current_app, jsonify, request

from app import limiter
from app.errors import APIError, get_request_id
from app.schemas.common import GeoPoint
from app.schemas.reports import ReverseGeocodeResponse

logger = logging.getLogger(__name__)

geocode_bp = Blueprint("geocode", __name__)

_CACHE_TTL_SECONDS = 3600.0
_REVERSE_CACHE: dict[tuple[float, float], tuple[float, str | None]] = {}
_SEARCH_CACHE: dict[str, tuple[float, list[dict[str, object]]]] = {}
_CACHE_LOCK = threading.Lock()
_NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
_NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"


def clear_geocode_cache() -> None:
    """Clear the in-memory geocoding caches (primarily for tests)."""
    with _CACHE_LOCK:
        _REVERSE_CACHE.clear()
        _SEARCH_CACHE.clear()


@geocode_bp.get("/api/geocode/reverse")
@limiter.limit("30/minute")
def reverse_geocode() -> tuple[Response, int]:
    """Reverse-geocode lat/lng via Nominatim with 1h TTL cache and graceful fallback."""
    lat_raw = request.args.get("lat")
    lng_raw = request.args.get("lng")
    if lat_raw is None or lng_raw is None or lat_raw == "" or lng_raw == "":
        raise APIError("VALIDATION_ERROR", "Query parameters 'lat' and 'lng' are required", 400)

    try:
        lat_val = float(lat_raw)
        lng_val = float(lng_raw)
    except ValueError as exc:
        raise APIError("VALIDATION_ERROR", "Invalid 'lat' or 'lng' coordinate format", 400) from exc

    point = GeoPoint(lat=lat_val, lng=lng_val)
    cache_key = (round(point.lat, 4), round(point.lng, 4))
    now = time.monotonic()

    with _CACHE_LOCK:
        cached = _REVERSE_CACHE.get(cache_key)
        if cached is not None:
            expires_at, cached_label = cached
            if now < expires_at:
                payload = ReverseGeocodeResponse(
                    address_label=cached_label,
                    request_id=get_request_id(),
                )
                return jsonify(payload.model_dump()), 200
            _REVERSE_CACHE.pop(cache_key, None)

    address_label: str | None = None
    user_agent = str(
        current_app.config.get("NOMINATIM_USER_AGENT", "PawRescue/0.1.0 (contact@pawrescue.org)")
    )

    try:
        resp = httpx.get(
            _NOMINATIM_REVERSE_URL,
            params={
                "lat": point.lat,
                "lon": point.lng,
                "format": "jsonv2",
            },
            headers={"User-Agent": user_agent},
            timeout=5.0,
        )
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, dict):
            raw_label = data.get("display_name")
            if isinstance(raw_label, str) and raw_label.strip():
                address_label = raw_label.strip()
        with _CACHE_LOCK:
            _REVERSE_CACHE[cache_key] = (now + _CACHE_TTL_SECONDS, address_label)
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Nominatim reverse-geocode failed for %s: %s", cache_key, exc)
        address_label = None

    payload = ReverseGeocodeResponse(
        address_label=address_label,
        request_id=get_request_id(),
    )
    return jsonify(payload.model_dump()), 200


@geocode_bp.get("/api/geocode/search")
@limiter.limit("30/minute")
def search_geocode() -> tuple[Response, int]:
    """Forward-geocode a place/landmark query via Nominatim with 1h TTL cache."""
    raw_query = request.args.get("q", "").strip()
    if len(raw_query) < 2:
        raise APIError(
            "VALIDATION_ERROR",
            "Query parameter 'q' must be at least 2 characters",
            400,
        )

    cache_key = raw_query.lower()
    now = time.monotonic()

    with _CACHE_LOCK:
        cached = _SEARCH_CACHE.get(cache_key)
        if cached is not None:
            expires_at, cached_items = cached
            if now < expires_at:
                return jsonify({"items": cached_items, "request_id": get_request_id()}), 200
            _SEARCH_CACHE.pop(cache_key, None)

    items: list[dict[str, object]] = []
    user_agent = str(
        current_app.config.get("NOMINATIM_USER_AGENT", "PawRescue/0.1.0 (contact@pawrescue.org)")
    )

    try:
        resp = httpx.get(
            _NOMINATIM_SEARCH_URL,
            params={
                "q": raw_query,
                "format": "jsonv2",
                "limit": 5,
            },
            headers={"User-Agent": user_agent},
            timeout=5.0,
        )
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, list):
            for entry in data:
                if not isinstance(entry, dict):
                    continue
                display_name = entry.get("display_name")
                lat_str = entry.get("lat")
                lon_str = entry.get("lon")
                if not isinstance(display_name, str) or not lat_str or not lon_str:
                    continue
                try:
                    point = GeoPoint(lat=float(lat_str), lng=float(lon_str))
                except (ValueError, TypeError):
                    continue
                items.append(
                    {
                        "display_name": display_name.strip(),
                        "lat": point.lat,
                        "lng": point.lng,
                    }
                )
        with _CACHE_LOCK:
            _SEARCH_CACHE[cache_key] = (now + _CACHE_TTL_SECONDS, items)
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Nominatim search-geocode failed for %r: %s", raw_query, exc)
        items = []

    return jsonify({"items": items, "request_id": get_request_id()}), 200
