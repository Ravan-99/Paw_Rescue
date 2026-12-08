"""Cached routing proxy endpoint (OpenRouteService / OSRM / Haversine fallback)."""

import math

from flask import Blueprint, Response, current_app, jsonify, request

from app import limiter
from app.errors import APIError, get_request_id
from app.schemas.common import GeoPoint
from app.services.routing import VALID_TRANSPORT_MODES, compute_route

routing_bp = Blueprint("routing", __name__)


def _parse_coord_pair(lat_param: str, lng_param: str) -> GeoPoint:
    lat_raw = request.args.get(lat_param)
    lng_raw = request.args.get(lng_param)
    if lat_raw is None or lng_raw is None or lat_raw == "" or lng_raw == "":
        raise APIError(
            "VALIDATION_ERROR",
            f"Query parameters '{lat_param}' and '{lng_param}' are required",
            400,
        )
    try:
        lat_val = float(lat_raw)
        lng_val = float(lng_raw)
    except ValueError as exc:
        raise APIError(
            "VALIDATION_ERROR",
            f"Invalid '{lat_param}' or '{lng_param}' coordinate format",
            400,
        ) from exc

    if not (math.isfinite(lat_val) and math.isfinite(lng_val)):
        raise APIError(
            "VALIDATION_ERROR",
            f"Coordinates '{lat_param}' and '{lng_param}' must be finite numbers",
            400,
        )
    return GeoPoint(lat=lat_val, lng=lng_val)


@routing_bp.get("/api/route")
@limiter.limit("60/minute")
def get_route() -> tuple[Response, int]:
    """Return a cached road/path route between origin and destination coordinates."""
    origin = _parse_coord_pair("from_lat", "from_lng")
    destination = _parse_coord_pair("to_lat", "to_lng")

    mode = (request.args.get("mode") or "bike").strip().lower()
    if mode not in VALID_TRANSPORT_MODES:
        raise APIError(
            "VALIDATION_ERROR",
            "Query parameter 'mode' must be one of: walking, bike, car, rickshaw",
            400,
        )

    ors_api_key = str(current_app.config.get("ORS_API_KEY", ""))
    ttl_seconds = int(current_app.config.get("ROUTING_CACHE_TTL_SECONDS", 60))

    route_data = compute_route(
        from_lat=origin.lat,
        from_lng=origin.lng,
        to_lat=destination.lat,
        to_lng=destination.lng,
        mode=mode,
        ors_api_key=ors_api_key,
        cache_ttl_seconds=ttl_seconds,
    )
    return jsonify({**route_data, "request_id": get_request_id()}), 200
