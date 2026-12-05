"""Lightweight httpx-based Supabase PostgREST, RPC, and Storage client."""

import hashlib
import logging
import os
import threading
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from flask import current_app, has_app_context

from app.errors import APIError

logger = logging.getLogger(__name__)


def coarsen_coordinates(lat: float, lng: float, seed: str = "") -> dict[str, float]:
    """Compute a privacy-safe coarse coordinate (~400 m grid + deterministic jitter)."""
    grid_step = 0.004
    coarse_lat = round(lat / grid_step) * grid_step
    coarse_lng = round(lng / grid_step) * grid_step

    if seed:
        digest = hashlib.sha256(seed.encode("utf-8")).digest()
        jitter_lat = ((digest[0] - 127.5) / 127.5) * 0.0008
        jitter_lng = ((digest[1] - 127.5) / 127.5) * 0.0008
        coarse_lat = min(90.0, max(-90.0, coarse_lat + jitter_lat))
        coarse_lng = min(180.0, max(-180.0, coarse_lng + jitter_lng))

    return {"lat": round(coarse_lat, 6), "lng": round(coarse_lng, 6)}


def _format_vector(embedding: list[float] | None) -> str | None:
    """Format a float list as a pgvector literal string for PostgREST."""
    if embedding is None:
        return None
    return "[" + ",".join(f"{val:.6f}" for val in embedding) + "]"


def _parse_geo_point(
    raw: Any, fallback_lat: float, fallback_lng: float, seed: str
) -> dict[str, float]:
    """Extract {lat, lng} from PostgREST GeoJSON or fallback to local coarsening."""
    if isinstance(raw, dict):
        if "lat" in raw and "lng" in raw:
            return {"lat": float(raw["lat"]), "lng": float(raw["lng"])}
        coords = raw.get("coordinates")
        if isinstance(coords, list) and len(coords) >= 2:
            return {"lat": float(coords[1]), "lng": float(coords[0])}
    return coarsen_coordinates(fallback_lat, fallback_lng, seed=seed)


class SupabaseClient:
    """HTTP client for Supabase PostgREST, RPC, and Storage endpoints."""

    def __init__(
        self,
        url: str | None = None,
        service_role_key: str | None = None,
        timeout: float = 10.0,
        storage_bucket: str = "report-images",
    ) -> None:
        self._url = url
        self._service_role_key = service_role_key
        self._timeout = timeout
        self._storage_bucket = storage_bucket

    def _resolve_config(self) -> tuple[str, str]:
        url = self._url
        key = self._service_role_key
        if url is None:
            url = (
                str(current_app.config.get("SUPABASE_URL", ""))
                if has_app_context()
                else os.getenv("SUPABASE_URL", "")
            )
        if key is None:
            key = (
                str(current_app.config.get("SUPABASE_SERVICE_ROLE_KEY", ""))
                if has_app_context()
                else os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
            )
        return url.strip().rstrip("/"), key.strip()

    @property
    def is_configured(self) -> bool:
        """Return True when both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set."""
        url, key = self._resolve_config()
        return bool(url and key)

    def _headers(self, key: str, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    def create_report(
        self,
        *,
        reporter_id: str,
        condition: str,
        lat: float,
        lng: float,
        description: str | None = None,
        species: str | None = None,
        severity: float | None = None,
        ai_confidence: float | None = None,
        is_ai_suggestion: bool = True,
        address_label: str | None = None,
    ) -> dict[str, Any]:
        """Insert a report row and return the persisted record with coarse_location."""
        url, key = self._resolve_config()
        if not url or not key:
            report_id = str(uuid.uuid4())
            return {
                "id": report_id,
                "reporter_id": reporter_id,
                "description": description,
                "species": species,
                "condition": condition,
                "severity": severity,
                "ai_confidence": ai_confidence,
                "is_ai_suggestion": is_ai_suggestion,
                "coarse_location": coarsen_coordinates(lat, lng, seed=report_id),
                "address_label": address_label,
                "status": "Pending",
                "created_at": datetime.now(UTC).isoformat(),
            }

        payload: dict[str, Any] = {
            "reporter_id": reporter_id,
            "condition": condition,
            "location": f"SRID=4326;POINT({lng} {lat})",
            "is_ai_suggestion": is_ai_suggestion,
            "status": "Pending",
        }
        if description is not None:
            payload["description"] = description
        if species is not None:
            payload["species"] = species
        if severity is not None:
            payload["severity"] = severity
        if ai_confidence is not None:
            payload["ai_confidence"] = ai_confidence
        if address_label is not None:
            payload["address_label"] = address_label

        try:
            resp = httpx.post(
                f"{url}/rest/v1/reports",
                headers=self._headers(key, prefer="return=representation"),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
            row = rows[0] if isinstance(rows, list) and rows else rows
        except httpx.HTTPError as exc:
            logger.error("Failed to insert report into Supabase: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to persist report", 502) from exc

        report_id = str(row["id"])
        row["coarse_location"] = _parse_geo_point(
            row.get("coarse_location"),
            lat,
            lng,
            seed=report_id,
        )
        return row

    def insert_report_image(
        self,
        *,
        report_id: str,
        storage_path: str,
        embedding: list[float] | None = None,
    ) -> dict[str, Any] | None:
        """Insert a report_images row with optional 512-d embedding."""
        url, key = self._resolve_config()
        if not url or not key:
            return None

        payload: dict[str, Any] = {
            "report_id": report_id,
            "storage_path": storage_path,
        }
        formatted = _format_vector(embedding)
        if formatted is not None:
            payload["embedding"] = formatted

        try:
            resp = httpx.post(
                f"{url}/rest/v1/report_images",
                headers=self._headers(key, prefer="return=representation"),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
            return rows[0] if isinstance(rows, list) and rows else rows
        except httpx.HTTPError as exc:
            logger.warning("Failed to insert report_image for %s: %s", report_id, exc)
            return None

    def insert_status_history(
        self,
        *,
        report_id: str,
        new_status: str,
        changed_by: str | None = None,
        old_status: str | None = None,
        note: str | None = None,
    ) -> dict[str, Any] | None:
        """Append an entry to status_history."""
        url, key = self._resolve_config()
        if not url or not key:
            return None

        payload: dict[str, Any] = {
            "report_id": report_id,
            "old_status": old_status,
            "new_status": new_status,
            "changed_by": changed_by,
            "note": note,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/status_history",
                headers=self._headers(key, prefer="return=representation"),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
            return rows[0] if isinstance(rows, list) and rows else rows
        except httpx.HTTPError as exc:
            logger.warning("Failed to insert status_history for %s: %s", report_id, exc)
            return None

    def find_duplicate_candidates(
        self,
        *,
        embedding: list[float],
        lat: float,
        lng: float,
        radius_meters: float = 500.0,
        similarity_threshold: float = 0.85,
        window_hours: int = 48,
    ) -> list[dict[str, Any]]:
        """Query the find_duplicate_candidates RPC for pgvector + PostGIS matches."""
        url, key = self._resolve_config()
        if not url or not key or not embedding:
            return []

        payload = {
            "query_embedding": _format_vector(embedding),
            "query_lat": lat,
            "query_lng": lng,
            "radius_meters": radius_meters,
            "similarity_threshold": similarity_threshold,
            "window_hours": window_hours,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/find_duplicate_candidates",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            if not isinstance(data, list):
                return []
            return [
                {
                    "report_id": str(item["report_id"]),
                    "similarity": float(item["similarity"]),
                    "distance_m": float(item["distance_m"]),
                }
                for item in data
                if "report_id" in item
            ]
        except httpx.HTTPError as exc:
            logger.warning("Duplicate candidate RPC failed: %s", exc)
            return []

    def insert_duplicate_links(
        self,
        *,
        report_id: str,
        candidates: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        """Insert candidate duplicate_links rows for a newly created report."""
        url, key = self._resolve_config()
        if not url or not key or not candidates:
            return []

        rows = [
            {
                "report_id": report_id,
                "duplicate_of": cand["report_id"],
                "similarity": cand.get("similarity"),
                "distance_m": cand.get("distance_m"),
                "status": "candidate",
            }
            for cand in candidates
            if cand.get("report_id") and cand["report_id"] != report_id
        ]
        if not rows:
            return []

        try:
            resp = httpx.post(
                f"{url}/rest/v1/duplicate_links",
                headers=self._headers(key, prefer="return=representation"),
                json=rows,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            return data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.warning("Failed to insert duplicate_links for %s: %s", report_id, exc)
            return []

    def download_storage_object(self, storage_path: str) -> bytes | None:
        """Download an image object from Supabase Storage for AI triage."""
        url, key = self._resolve_config()
        if not url or not key or not storage_path:
            return None

        clean_path = storage_path.lstrip("/")
        try:
            resp = httpx.get(
                f"{url}/storage/v1/object/{self._storage_bucket}/{clean_path}",
                headers={"apikey": key, "Authorization": f"Bearer {key}"},
                timeout=self._timeout,
            )
            resp.raise_for_status()
            return resp.content
        except httpx.HTTPError as exc:
            logger.warning("Failed to download storage object %s: %s", clean_path, exc)
            return None


_default_client: SupabaseClient | None = None
_client_lock = threading.Lock()


def get_supabase_client() -> SupabaseClient:
    """Return the process-wide SupabaseClient singleton."""
    global _default_client
    with _client_lock:
        if _default_client is None:
            _default_client = SupabaseClient()
        return _default_client
