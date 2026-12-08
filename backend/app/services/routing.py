"""Cached multi-provider routing service (OpenRouteService -> OSRM -> Haversine fallback)."""

import logging
import math
import threading
import time
from typing import Any, Literal

import httpx

logger = logging.getLogger(__name__)

TransportMode = Literal["walking", "bike", "car", "rickshaw"]

VALID_TRANSPORT_MODES: frozenset[str] = frozenset({"walking", "bike", "car", "rickshaw"})

_ORS_BASE_URL = "https://api.openrouteservice.org/v2/directions"
_OSRM_BASE_URL = "https://router.project-osrm.org/route/v1"

_ORS_PROFILES: dict[str, str] = {
    "car": "driving-car",
    "bike": "cycling-regular",
    "walking": "foot-walking",
    "rickshaw": "cycling-regular",
}

_OSRM_PROFILES: dict[str, str] = {
    "car": "driving",
    "bike": "bike",
    "walking": "foot",
    "rickshaw": "bike",
}

_MODE_URBAN_SPEED_KMH: dict[str, float] = {
    "walking": 4.5,
    "rickshaw": 14.0,
    "bike": 22.0,
    "car": 24.0,
}

# Rickshaw uses cycling-regular geometry with an urban traffic factor.
_RICKSHAW_DURATION_FACTOR = 1.25
_GRID_STEP_DEGREES = 0.0005  # ~50 m grid cell
_MAX_ROUTE_CACHE_ENTRIES = 500

_ROUTE_CACHE: dict[tuple[float, float, float, float, str], tuple[float, dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()


def clear_route_cache() -> None:
    """Clear the in-memory route cache (primarily for tests)."""
    with _CACHE_LOCK:
        _ROUTE_CACHE.clear()


def _quantize_coord(value: float) -> float:
    """Quantize a lat/lng coordinate to ~50 m (0.0005 deg) grid cells."""
    return round(round(value / _GRID_STEP_DEGREES) * _GRID_STEP_DEGREES, 4)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return great-circle distance in kilometers between two WGS-84 points."""
    earth_radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * earth_radius_km * math.asin(min(1.0, math.sqrt(a)))


def _build_haversine_fallback(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str,
) -> dict[str, Any]:
    distance_km = haversine_km(from_lat, from_lng, to_lat, to_lng)
    speed_kmh = _MODE_URBAN_SPEED_KMH[mode]
    duration_s = round((distance_km / speed_kmh) * 3600.0) if distance_km > 0 else 0
    if distance_km > 0 and duration_s < 1:
        duration_s = 1
    duration_min = max(1, round(duration_s / 60.0)) if distance_km > 0 else 0
    return {
        "points": [
            {"lat": from_lat, "lng": from_lng},
            {"lat": to_lat, "lng": to_lng},
        ],
        "distance_m": round(distance_km * 1000.0, 1),
        "distance_km": round(distance_km, 2),
        "duration_s": int(duration_s),
        "duration_min": int(duration_min),
        "mode": mode,
        "is_approx": True,
        "provider": "approx",
    }


def _extract_geojson_points(raw_coords: Any) -> list[dict[str, float]]:
    if not isinstance(raw_coords, list):
        return []
    points: list[dict[str, float]] = []
    for coord in raw_coords:
        if not isinstance(coord, (list, tuple)) or len(coord) < 2:
            continue
        lng = float(coord[0])
        lat = float(coord[1])
        if not (math.isfinite(lat) and math.isfinite(lng)):
            continue
        points.append({"lat": lat, "lng": lng})
    return points


def _fetch_ors_route(
    *,
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str,
    api_key: str,
) -> dict[str, Any] | None:
    profile = _ORS_PROFILES[mode]
    url = f"{_ORS_BASE_URL}/{profile}/geojson"
    try:
        resp = httpx.post(
            url,
            headers={
                "Authorization": api_key,
                "Content-Type": "application/json",
            },
            json={
                "coordinates": [[from_lng, from_lat], [to_lng, to_lat]],
            },
            timeout=5.0,
        )
        resp.raise_for_status()
        data = resp.json()
        features = data.get("features") if isinstance(data, dict) else None
        if not isinstance(features, list) or not features:
            return None
        feature = features[0]
        if not isinstance(feature, dict):
            return None
        geometry = feature.get("geometry") or {}
        points = _extract_geojson_points(geometry.get("coordinates"))
        if len(points) < 2:
            return None
        summary = (feature.get("properties") or {}).get("summary") or {}
        distance_m = float(summary["distance"])
        duration_s = float(summary["duration"])
        if mode == "rickshaw":
            duration_s *= _RICKSHAW_DURATION_FACTOR
        duration_s_int = max(1, round(duration_s)) if distance_m > 0 else 0
        duration_min = max(1, round(duration_s_int / 60.0)) if distance_m > 0 else 0
        return {
            "points": points,
            "distance_m": round(distance_m, 1),
            "distance_km": round(distance_m / 1000.0, 2),
            "duration_s": duration_s_int,
            "duration_min": duration_min,
            "mode": mode,
            "is_approx": False,
            "provider": "ors",
        }
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        # Never log exc details that could echo request headers/API keys.
        logger.warning("OpenRouteService routing failed (%s); falling back", type(exc).__name__)
        return None


def _fetch_osrm_route(
    *,
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str,
) -> dict[str, Any] | None:
    profile = _OSRM_PROFILES[mode]
    url = f"{_OSRM_BASE_URL}/{profile}/{from_lng},{from_lat};{to_lng},{to_lat}"
    try:
        resp = httpx.get(
            url,
            params={"overview": "full", "geometries": "geojson"},
            timeout=4.0,
        )
        resp.raise_for_status()
        data = resp.json()
        routes = data.get("routes") if isinstance(data, dict) else None
        if not isinstance(routes, list) or not routes:
            return None
        route = routes[0]
        if not isinstance(route, dict):
            return None
        geometry = route.get("geometry") or {}
        points = _extract_geojson_points(geometry.get("coordinates"))
        if len(points) < 2:
            return None
        distance_m = float(route["distance"])
        duration_s = float(route["duration"])
        is_approx = False
        if mode != "car":
            # Public OSRM hosts driving profiles reliably; derive mode ETA from urban speed.
            speed_kmh = _MODE_URBAN_SPEED_KMH[mode]
            duration_s = (distance_m / 1000.0 / speed_kmh) * 3600.0
            is_approx = True
        duration_s_int = max(1, round(duration_s)) if distance_m > 0 else 0
        duration_min = max(1, round(duration_s_int / 60.0)) if distance_m > 0 else 0
        return {
            "points": points,
            "distance_m": round(distance_m, 1),
            "distance_km": round(distance_m / 1000.0, 2),
            "duration_s": duration_s_int,
            "duration_min": duration_min,
            "mode": mode,
            "is_approx": is_approx,
            "provider": "osrm",
        }
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        logger.warning("OSRM routing failed (%s); using Haversine fallback", type(exc).__name__)
        return None


def compute_route(
    *,
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    mode: str = "bike",
    ors_api_key: str = "",
    cache_ttl_seconds: int = 60,
) -> dict[str, Any]:
    """Compute a route with ~50 m grid caching and ORS -> OSRM -> Haversine fallback."""
    cache_key = (
        _quantize_coord(from_lat),
        _quantize_coord(from_lng),
        _quantize_coord(to_lat),
        _quantize_coord(to_lng),
        mode,
    )
    now = time.monotonic()

    if cache_ttl_seconds > 0:
        with _CACHE_LOCK:
            cached = _ROUTE_CACHE.get(cache_key)
            if cached is not None:
                expires_at, cached_route = cached
                if now < expires_at:
                    return {**cached_route, "cached": True}
                _ROUTE_CACHE.pop(cache_key, None)

    result: dict[str, Any] | None = None
    cleaned_key = ors_api_key.strip()
    if cleaned_key:
        result = _fetch_ors_route(
            from_lat=from_lat,
            from_lng=from_lng,
            to_lat=to_lat,
            to_lng=to_lng,
            mode=mode,
            api_key=cleaned_key,
        )

    if result is None:
        result = _fetch_osrm_route(
            from_lat=from_lat,
            from_lng=from_lng,
            to_lat=to_lat,
            to_lng=to_lng,
            mode=mode,
        )

    if result is None:
        result = _build_haversine_fallback(from_lat, from_lng, to_lat, to_lng, mode)

    if cache_ttl_seconds > 0:
        with _CACHE_LOCK:
            if len(_ROUTE_CACHE) >= _MAX_ROUTE_CACHE_ENTRIES and cache_key not in _ROUTE_CACHE:
                oldest_key = next(iter(_ROUTE_CACHE))
                _ROUTE_CACHE.pop(oldest_key, None)
            _ROUTE_CACHE[cache_key] = (now + float(cache_ttl_seconds), dict(result))

    return {**result, "cached": False}
