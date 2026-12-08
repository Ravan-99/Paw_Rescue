"""Lightweight httpx-based Supabase PostgREST, RPC, and Storage client."""

import hashlib
import logging
import os
import struct
import threading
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


def _parse_exact_geo_point(raw: Any) -> dict[str, float] | None:
    """Extract {lat, lng} from a dict, GeoJSON Point, WKT POINT, or PostGIS EWKB hex."""
    if isinstance(raw, dict):
        if "lat" in raw and "lng" in raw:
            return {"lat": float(raw["lat"]), "lng": float(raw["lng"])}
        coords = raw.get("coordinates")
        if isinstance(coords, list) and len(coords) >= 2:
            return {"lat": float(coords[1]), "lng": float(coords[0])}
        return None

    if not isinstance(raw, str):
        return None

    text = raw.strip()
    if not text:
        return None

    # WKT: "POINT(lng lat)" or "SRID=4326;POINT(lng lat)"
    upper = text.upper()
    if "POINT(" in upper:
        try:
            inner = text[upper.index("POINT(") + 6 : text.index(")", upper.index("POINT("))]
            parts = inner.strip().split()
            if len(parts) >= 2:
                return {"lat": float(parts[1]), "lng": float(parts[0])}
        except (ValueError, IndexError):
            return None

    # PostGIS EWKB hex string
    try:
        buf = bytes.fromhex(text)
    except ValueError:
        return None

    if len(buf) < 21:
        return None

    endian = "<" if buf[0] == 1 else ">"
    (wkb_type,) = struct.unpack(f"{endian}I", buf[1:5])
    has_srid = bool(wkb_type & 0x20000000)
    geom_type = wkb_type & 0xFF
    if geom_type != 1:
        return None

    offset = 9 if has_srid else 5
    if len(buf) < offset + 16:
        return None

    lng, lat = struct.unpack(f"{endian}dd", buf[offset : offset + 16])
    return {"lat": float(lat), "lng": float(lng)}


def _parse_geo_point(
    raw: Any, fallback_lat: float, fallback_lng: float, seed: str
) -> dict[str, float]:
    """Extract {lat, lng} from PostgREST GeoJSON or fallback to local coarsening."""
    parsed = _parse_exact_geo_point(raw)
    if parsed is not None:
        return parsed
    return coarsen_coordinates(fallback_lat, fallback_lng, seed=seed)


def _parse_content_range_total(header_val: str | None, fallback: int) -> int:
    """Extract total row count from PostgREST Content-Range header (e.g. '0-19/42')."""
    if not header_val or "/" not in header_val:
        return fallback
    total_part = header_val.rsplit("/", 1)[-1].strip()
    if total_part.isdigit():
        return int(total_part)
    return fallback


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

    def _require_configured(self) -> tuple[str, str]:
        """Return (url, service_role_key) or raise 503 PERSISTENCE_UNAVAILABLE."""
        url, key = self._resolve_config()
        if not url or not key:
            raise APIError(
                "PERSISTENCE_UNAVAILABLE",
                "Database persistence is not configured",
                503,
            )
        return url, key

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
        if not self.is_configured:
            raise APIError(
                "PERSISTENCE_UNAVAILABLE",
                "Database persistence is not configured",
                503,
            )

        url, key = self._resolve_config()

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

    def create_report_atomic(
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
        storage_path: str | None = None,
        ai_rescue_brief: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Atomically insert report, status_history, and optional report_images via RPC."""
        if not self.is_configured:
            raise APIError(
                "PERSISTENCE_UNAVAILABLE",
                "Database persistence is not configured",
                503,
            )

        url, key = self._resolve_config()
        payload: dict[str, Any] = {
            "p_reporter_id": reporter_id,
            "p_description": description,
            "p_condition": condition,
            "p_lat": lat,
            "p_lng": lng,
            "p_address_label": address_label,
            "p_species": species,
            "p_severity": severity,
            "p_ai_confidence": ai_confidence,
            "p_is_ai_suggestion": is_ai_suggestion,
            "p_storage_path": storage_path,
            "p_ai_rescue_brief": ai_rescue_brief,
        }

        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/create_report_atomic",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            row = data[0] if isinstance(data, list) and data else data
            if not isinstance(row, dict) or "id" not in row:
                raise APIError(
                    "DATABASE_ERROR",
                    "Unexpected response from create_report_atomic",
                    502,
                )
        except httpx.HTTPError as exc:
            logger.error("Failed to create report atomically in Supabase: %s", exc)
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
    ) -> dict[str, Any] | None:
        """Insert a report_images row."""
        url, key = self._resolve_config()
        if not url or not key:
            return None

        payload: dict[str, Any] = {
            "report_id": report_id,
            "storage_path": storage_path,
        }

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

    def find_duplicate_candidates_v2(
        self,
        *,
        lat: float,
        lng: float,
        species: str | None,
        radius_meters: float = 150.0,
        window_hours: int = 6,
    ) -> list[dict[str, Any]]:
        """Query find_duplicate_candidates_v2 RPC for PostGIS + same-species matches."""
        url, key = self._resolve_config()
        clean_species = (species or "").strip().lower()
        if not url or not key or not clean_species:
            return []

        payload = {
            "query_lat": lat,
            "query_lng": lng,
            "query_species": clean_species,
            "radius_meters": radius_meters,
            "window_hours": window_hours,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/find_duplicate_candidates_v2",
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
                    "similarity": (
                        float(item["similarity"]) if item.get("similarity") is not None else None
                    ),
                    "distance_m": float(item["distance_m"]),
                }
                for item in data
                if "report_id" in item
            ]
        except httpx.HTTPError as exc:
            logger.warning("Duplicate candidate v2 RPC failed: %s", exc)
            return []

    def escalate_unaccepted_reports(
        self,
        *,
        timeout_minutes: int = 10,
        escalation_radius_km: float = 15.0,
    ) -> list[dict[str, Any]]:
        """Best-effort call to escalate_unaccepted_reports RPC."""
        url, key = self._resolve_config()
        if not url or not key:
            return []

        payload = {
            "p_timeout_minutes": timeout_minutes,
            "p_expanded_radius_km": escalation_radius_km,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/escalate_unaccepted_reports",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            return data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.warning("escalate_unaccepted_reports RPC failed: %s", exc)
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

    def list_public_reports(
        self,
        *,
        status: str | None = None,
        page: int = 1,
        per_page: int = 20,
    ) -> tuple[list[dict[str, Any]], int]:
        """List privacy-safe reports from public_reports_view (coarse location only)."""
        url, key = self._require_configured()
        params: dict[str, str | int] = {
            "select": (
                "id,description,species,condition,severity,ai_confidence,"
                "is_ai_suggestion,ai_rescue_brief,coarse_location,address_label,"
                "status,escalated_at,alert_radius_km,created_at"
            ),
            "order": "created_at.desc",
            "limit": per_page,
            "offset": (page - 1) * per_page,
        }
        if status:
            params["status"] = f"eq.{status}"

        try:
            resp = httpx.get(
                f"{url}/rest/v1/public_reports_view",
                headers=self._headers(key, prefer="count=exact"),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to list public reports: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to list reports", 502) from exc

        total = _parse_content_range_total(resp.headers.get("Content-Range"), len(rows))
        normalized: list[dict[str, Any]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            coarse = _parse_exact_geo_point(row.get("coarse_location"))
            if coarse is None:
                continue
            normalized.append(
                {
                    "id": str(row["id"]),
                    "description": row.get("description"),
                    "species": row.get("species"),
                    "condition": row["condition"],
                    "severity": row.get("severity"),
                    "ai_confidence": row.get("ai_confidence"),
                    "is_ai_suggestion": bool(row.get("is_ai_suggestion", True)),
                    "ai_rescue_brief": row.get("ai_rescue_brief"),
                    "coarse_location": coarse,
                    "address_label": row.get("address_label"),
                    "status": row["status"],
                    "image_urls": row.get("image_urls") or [],
                    "escalated_at": (
                        str(row["escalated_at"]) if row.get("escalated_at") is not None else None
                    ),
                    "alert_radius_km": (
                        float(row["alert_radius_km"])
                        if row.get("alert_radius_km") is not None
                        else None
                    ),
                    "created_at": str(row["created_at"]),
                }
            )
        return normalized, total

    def get_report_by_id(self, report_id: str) -> dict[str, Any] | None:
        """Fetch a single report by ID, including reporter_id and exact location."""
        url, key = self._require_configured()
        params = {
            "id": f"eq.{report_id}",
            "select": (
                "id,reporter_id,description,species,condition,severity,ai_confidence,"
                "is_ai_suggestion,ai_rescue_brief,location,coarse_location,address_label,status,"
                "escalated_at,alert_radius_km,created_at,report_images(storage_path)"
            ),
            "limit": 1,
        }
        try:
            resp = httpx.get(
                f"{url}/rest/v1/reports",
                headers=self._headers(key),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to fetch report %s: %s", report_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to fetch report", 502) from exc

        if not rows or not isinstance(rows[0], dict):
            return None

        row = rows[0]
        raw_images = row.get("report_images")
        raw_paths = (
            [
                str(img["storage_path"])
                for img in raw_images
                if isinstance(img, dict) and img.get("storage_path")
            ]
            if isinstance(raw_images, list)
            else (row.get("image_urls") or [])
        )
        image_urls = [self._sign_storage_url(str(p)) for p in raw_paths]
        exact = _parse_exact_geo_point(row.get("location"))
        coarse = _parse_exact_geo_point(row.get("coarse_location"))
        if coarse is None and exact is not None:
            coarse = coarsen_coordinates(exact["lat"], exact["lng"], seed=str(row["id"]))

        return {
            "id": str(row["id"]),
            "reporter_id": str(row["reporter_id"]) if row.get("reporter_id") else None,
            "description": row.get("description"),
            "species": row.get("species"),
            "condition": row["condition"],
            "severity": row.get("severity"),
            "ai_confidence": row.get("ai_confidence"),
            "is_ai_suggestion": bool(row.get("is_ai_suggestion", True)),
            "ai_rescue_brief": row.get("ai_rescue_brief"),
            "coarse_location": coarse,
            "exact_location": exact,
            "address_label": row.get("address_label"),
            "status": row["status"],
            "image_urls": image_urls,
            "escalated_at": (
                str(row["escalated_at"]) if row.get("escalated_at") is not None else None
            ),
            "alert_radius_km": (
                float(row["alert_radius_km"]) if row.get("alert_radius_km") is not None else None
            ),
            "created_at": str(row["created_at"]),
        }

    def get_nearby_reports(
        self,
        *,
        lat: float,
        lng: float,
        radius_km: float = 10.0,
    ) -> list[dict[str, Any]]:
        """Query the get_nearby_reports RPC for ranked reports with exact coordinates."""
        url, key = self._require_configured()
        payload = {
            "query_lat": lat,
            "query_lng": lng,
            "radius_km": radius_km,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/get_nearby_reports",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to fetch nearby reports: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to fetch nearby reports", 502) from exc

        results: list[dict[str, Any]] = []
        for item in rows:
            if not isinstance(item, dict) or "id" not in item:
                continue
            exact = _parse_exact_geo_point(item.get("exact_location"))
            if exact is None and "exact_lat" in item and "exact_lng" in item:
                exact = {"lat": float(item["exact_lat"]), "lng": float(item["exact_lng"])}
            coarse = _parse_exact_geo_point(item.get("coarse_location"))
            if coarse is None and "coarse_lat" in item and "coarse_lng" in item:
                coarse = {"lat": float(item["coarse_lat"]), "lng": float(item["coarse_lng"])}
            if exact is None or coarse is None:
                continue

            results.append(
                {
                    "id": str(item["id"]),
                    "description": item.get("description"),
                    "species": item.get("species"),
                    "condition": item["condition"],
                    "severity": item.get("severity"),
                    "ai_confidence": item.get("ai_confidence"),
                    "is_ai_suggestion": bool(item.get("is_ai_suggestion", True)),
                    "ai_rescue_brief": item.get("ai_rescue_brief"),
                    "coarse_location": coarse,
                    "exact_location": exact,
                    "address_label": item.get("address_label"),
                    "status": item["status"],
                    "image_urls": item.get("image_urls") or [],
                    "escalated_at": (
                        str(item["escalated_at"]) if item.get("escalated_at") is not None else None
                    ),
                    "alert_radius_km": (
                        float(item["alert_radius_km"])
                        if item.get("alert_radius_km") is not None
                        else None
                    ),
                    "created_at": str(item["created_at"]),
                    "distance_km": (
                        float(item["distance_km"]) if item.get("distance_km") is not None else None
                    ),
                    "priority_score": (
                        float(item["priority_score"])
                        if item.get("priority_score") is not None
                        else None
                    ),
                    "duplicate_candidates": item.get("duplicate_candidates") or [],
                }
            )

        if results:
            images_map = self._fetch_report_images_map([r["id"] for r in results])
            for r in results:
                raw_paths = images_map.get(r["id"]) or r.get("image_urls") or []
                r["image_urls"] = [self._sign_storage_url(str(p)) for p in raw_paths]
        return results

    def _sign_storage_url(self, storage_path: str) -> str:
        """Return a short-lived signed Storage URL for report-images."""
        cleaned = storage_path.strip().lstrip("/")
        if not cleaned:
            return ""
        if cleaned.startswith(("http://", "https://")):
            return cleaned
        url, key = self._require_configured()
        try:
            resp = httpx.post(
                f"{url}/storage/v1/object/sign/report-images/{cleaned}",
                headers=self._headers(key),
                json={"expiresIn": 3600},
                timeout=self._timeout,
            )
            if resp.status_code < 400:
                signed_path = resp.json().get("signedURL") or resp.json().get("signedUrl")
                if isinstance(signed_path, str) and signed_path:
                    if signed_path.startswith(("http://", "https://")):
                        return signed_path
                    if signed_path.startswith("/storage/v1"):
                        return f"{url}{signed_path}"
                    return f"{url}/storage/v1{signed_path}"
        except httpx.HTTPError:
            pass
        return cleaned

    def _fetch_report_images_map(self, report_ids: list[str]) -> dict[str, list[str]]:
        """Batch-fetch storage_path entries from report_images for a list of report IDs."""
        if not report_ids:
            return {}
        url, key = self._require_configured()
        ids_filter = ",".join(report_ids)
        try:
            resp = httpx.get(
                f"{url}/rest/v1/report_images",
                headers=self._headers(key),
                params={
                    "report_id": f"in.({ids_filter})",
                    "select": "report_id,storage_path",
                },
                timeout=self._timeout,
            )
            if resp.status_code >= 400:
                return {}
            rows = resp.json()
        except httpx.HTTPError:
            return {}

        mapping: dict[str, list[str]] = {}
        if isinstance(rows, list):
            for row in rows:
                if not isinstance(row, dict):
                    continue
                rid = str(row.get("report_id") or "")
                spath = str(row.get("storage_path") or "")
                if rid and spath:
                    mapping.setdefault(rid, []).append(spath)
        return mapping

    def accept_report(self, *, report_id: str, volunteer_id: str) -> dict[str, Any]:
        """Atomically accept a Pending report via accept_report_atomic RPC."""
        url, key = self._require_configured()
        payload = {
            "p_report_id": report_id,
            "p_volunteer_id": volunteer_id,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/accept_report_atomic",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.error("Failed to call accept_report_atomic: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to accept report", 502) from exc

        if resp.status_code >= 400:
            err_text = resp.text or ""
            if "REPORT_NOT_FOUND" in err_text:
                raise APIError("REPORT_NOT_FOUND", "Report not found", 404)
            if "REPORT_ALREADY_CLAIMED" in err_text:
                raise APIError(
                    "REPORT_ALREADY_CLAIMED",
                    "Report has already been accepted or closed",
                    409,
                )
            logger.error("accept_report_atomic returned %s: %s", resp.status_code, err_text)
            raise APIError("DATABASE_ERROR", "Failed to accept report", 502)

        data = resp.json()
        row = data[0] if isinstance(data, list) and data else data
        if not isinstance(row, dict) or "id" not in row:
            raise APIError("DATABASE_ERROR", "Unexpected response from accept_report_atomic", 502)
        return {"id": str(row["id"]), "status": str(row.get("status", "Accepted"))}

    def update_report_status(
        self,
        report_id: str,
        new_status: str,
        changed_by: str,
        note: str | None = None,
    ) -> dict[str, Any]:
        """Atomically update report status and append status_history via RPC."""
        url, key = self._require_configured()
        payload = {
            "p_report_id": report_id,
            "p_new_status": new_status,
            "p_changed_by": changed_by,
            "p_note": note,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/update_report_status_atomic",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.error("Failed to call update_report_status_atomic: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to update report status", 502) from exc

        if resp.status_code >= 400:
            err_text = resp.text or ""
            if "REPORT_NOT_FOUND" in err_text:
                raise APIError("REPORT_NOT_FOUND", "Report not found", 404)
            if "INVALID_STATUS_TRANSITION" in err_text:
                raise APIError(
                    "INVALID_STATUS_TRANSITION",
                    "Report status cannot transition from a terminal state",
                    409,
                )
            if "INVALID_STATUS" in err_text:
                raise APIError("VALIDATION_ERROR", "Invalid report status", 400)
            logger.error("update_report_status_atomic returned %s: %s", resp.status_code, err_text)
            raise APIError("DATABASE_ERROR", "Failed to update report status", 502)

        data = resp.json()
        row = data[0] if isinstance(data, list) and data else data
        if not isinstance(row, dict) or "id" not in row:
            raise APIError(
                "DATABASE_ERROR",
                "Unexpected response from update_report_status_atomic",
                502,
            )
        resolved_status = str(row.get("new_status", new_status))
        if resolved_status not in {"Accepted", "In Progress"}:
            self.delete_volunteer_live_location(report_id)
        return {
            "id": str(row["id"]),
            "old_status": row.get("old_status"),
            "new_status": resolved_status,
        }

    def delete_volunteer_live_location(self, case_id: str) -> None:
        """Best-effort delete of any live-location row for a closed or released case."""
        url, key = self._resolve_config()
        if not url or not key:
            return
        try:
            resp = httpx.delete(
                f"{url}/rest/v1/volunteer_live_location",
                headers=self._headers(key),
                params={"case_id": f"eq.{case_id}"},
                timeout=self._timeout,
            )
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            logger.warning("Failed to clear volunteer_live_location for %s: %s", case_id, exc)

    def _normalize_live_location_row(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "case_id": str(row["case_id"]),
            "volunteer_id": str(row["volunteer_id"]),
            "lat": float(row["lat"]),
            "lng": float(row["lng"]),
            "heading": float(row["heading"]) if row.get("heading") is not None else None,
            "speed": float(row["speed"]) if row.get("speed") is not None else None,
            "accuracy": float(row["accuracy"]) if row.get("accuracy") is not None else None,
            "transport_mode": str(row.get("transport_mode") or "bike"),
            "is_paused": bool(row.get("is_paused", False)),
            "arrived_at": (
                str(row["arrived_at"]) if row.get("arrived_at") is not None else None
            ),
            "client_ts": str(row["client_ts"]),
            "updated_at": str(row["updated_at"]),
        }

    def upsert_volunteer_live_location(
        self,
        *,
        case_id: str,
        volunteer_id: str,
        lat: float,
        lng: float,
        heading: float | None = None,
        speed: float | None = None,
        accuracy: float | None = None,
        transport_mode: str = "bike",
        is_paused: bool = False,
        arrived: bool = False,
        client_ts: str | None = None,
    ) -> dict[str, Any]:
        """Upsert last-known live volunteer coordinates via upsert_volunteer_live_location RPC."""
        url, key = self._require_configured()
        payload = {
            "p_case_id": case_id,
            "p_volunteer_id": volunteer_id,
            "p_lat": lat,
            "p_lng": lng,
            "p_heading": heading,
            "p_speed": speed,
            "p_accuracy": accuracy,
            "p_transport_mode": transport_mode,
            "p_is_paused": is_paused,
            "p_arrived": arrived,
            "p_client_ts": client_ts or datetime.now(UTC).isoformat(),
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/upsert_volunteer_live_location",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.error("Failed to call upsert_volunteer_live_location: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to update live location", 502) from exc

        if resp.status_code >= 400:
            err_text = resp.text or ""
            if "REPORT_NOT_FOUND" in err_text:
                raise APIError("REPORT_NOT_FOUND", "Report not found", 404)
            if "NOT_ASSIGNED" in err_text:
                raise APIError(
                    "FORBIDDEN",
                    "Only the assigned volunteer can update live location",
                    403,
                )
            if "STALE_TIMESTAMP" in err_text:
                raise APIError(
                    "STALE_TIMESTAMP",
                    "Location update timestamp is older than the latest recorded update",
                    409,
                )
            if "RATE_LIMITED" in err_text:
                raise APIError(
                    "RATE_LIMITED",
                    "Live location updates are rate-limited; wait before retrying",
                    429,
                )
            if "INVALID_STATUS" in err_text:
                raise APIError(
                    "INVALID_STATE",
                    "Live location is only accepted for Accepted or In Progress cases",
                    409,
                )
            if any(
                code in err_text
                for code in (
                    "INVALID_COORDINATES",
                    "INVALID_HEADING",
                    "INVALID_SPEED",
                    "INVALID_ACCURACY",
                    "INVALID_TRANSPORT_MODE",
                )
            ):
                raise APIError("VALIDATION_ERROR", "Invalid live location parameters", 400)
            logger.error(
                "upsert_volunteer_live_location returned %s: %s", resp.status_code, err_text
            )
            raise APIError("DATABASE_ERROR", "Failed to update live location", 502)

        data = resp.json()
        row = data[0] if isinstance(data, list) and data else data
        if not isinstance(row, dict) or "case_id" not in row:
            raise APIError(
                "DATABASE_ERROR",
                "Unexpected response from upsert_volunteer_live_location",
                502,
            )
        return self._normalize_live_location_row(row)

    def get_assigned_volunteer_info(self, report_id: str) -> dict[str, Any] | None:
        """Fetch assigned volunteer's privacy-safe info (first_name, is_verified, role)."""
        url, key = self._require_configured()
        params: dict[str, str | int] = {
            "report_id": f"eq.{report_id}",
            "completed_at": "is.null",
            "select": (
                "volunteer_id,accepted_at,completed_at,profiles(id,full_name,is_verified,role)"
            ),
            "order": "accepted_at.desc",
            "limit": 1,
        }
        try:
            resp = httpx.get(
                f"{url}/rest/v1/rescue_assignments",
                headers=self._headers(key),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to fetch assignment for report %s: %s", report_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to fetch case assignment", 502) from exc

        if not rows or not isinstance(rows[0], dict):
            return None

        row = rows[0]
        volunteer_id = row.get("volunteer_id")
        if not volunteer_id:
            return None

        raw_profile = row.get("profiles")
        if isinstance(raw_profile, list):
            profile = raw_profile[0] if raw_profile and isinstance(raw_profile[0], dict) else {}
        elif isinstance(raw_profile, dict):
            profile = raw_profile
        else:
            profile = {}

        raw_name = str(profile.get("full_name") or "").strip()
        first_name = raw_name.split()[0] if raw_name else "Volunteer"

        return {
            "id": str(volunteer_id),
            "first_name": first_name,
            "is_verified": bool(profile.get("is_verified", False)),
            "role": str(profile["role"]) if profile.get("role") else None,
        }

    def get_volunteer_live_location(self, case_id: str) -> dict[str, Any] | None:
        """Fetch the single latest live-location snapshot for an active case."""
        url, key = self._require_configured()
        params: dict[str, str | int] = {
            "case_id": f"eq.{case_id}",
            "select": (
                "case_id,volunteer_id,lat,lng,heading,speed,accuracy,"
                "transport_mode,is_paused,arrived_at,client_ts,updated_at"
            ),
            "limit": 1,
        }
        try:
            resp = httpx.get(
                f"{url}/rest/v1/volunteer_live_location",
                headers=self._headers(key),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to fetch live location for %s: %s", case_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to fetch live location", 502) from exc

        if not rows or not isinstance(rows[0], dict):
            return None
        return self._normalize_live_location_row(rows[0])

    def release_report(
        self,
        *,
        report_id: str,
        volunteer_id: str,
        reason: str | None = None,
    ) -> dict[str, Any]:
        """Atomically release an accepted/in-progress case back to Pending via RPC."""
        url, key = self._require_configured()
        payload = {
            "p_report_id": report_id,
            "p_volunteer_id": volunteer_id,
            "p_reason": reason,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/release_report_atomic",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.error("Failed to call release_report_atomic: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to release report", 502) from exc

        if resp.status_code >= 400:
            err_text = resp.text or ""
            if "REPORT_NOT_FOUND" in err_text:
                raise APIError("REPORT_NOT_FOUND", "Report not found", 404)
            if "NOT_ASSIGNED" in err_text:
                raise APIError(
                    "FORBIDDEN",
                    "Only the assigned volunteer can release this report",
                    403,
                )
            if "INVALID_STATUS_TRANSITION" in err_text:
                raise APIError(
                    "INVALID_STATUS_TRANSITION",
                    "Only Accepted or In Progress cases can be released",
                    409,
                )
            logger.error("release_report_atomic returned %s: %s", resp.status_code, err_text)
            raise APIError("DATABASE_ERROR", "Failed to release report", 502)

        data = resp.json()
        row = data[0] if isinstance(data, list) and data else data
        if not isinstance(row, dict) or "id" not in row:
            raise APIError(
                "DATABASE_ERROR",
                "Unexpected response from release_report_atomic",
                502,
            )
        return {"id": str(row["id"]), "status": str(row.get("status", "Pending"))}

    def insert_ai_feedback(
        self,
        report_id: str,
        field: str,
        ai_value: str,
        human_value: str,
        volunteer_id: str,
    ) -> dict[str, Any]:
        """Insert HITL AI feedback and update the corresponding column on reports."""
        if field not in {"species", "condition", "severity"}:
            raise APIError(
                "VALIDATION_ERROR",
                "Field must be one of 'species', 'condition', or 'severity'",
                400,
            )

        update_value: str | float = human_value
        if field == "severity":
            try:
                update_value = float(human_value)
            except ValueError as exc:
                raise APIError(
                    "VALIDATION_ERROR",
                    "Severity human_value must be a number",
                    400,
                ) from exc
            if not (0.0 <= update_value <= 1.0):
                raise APIError(
                    "VALIDATION_ERROR",
                    "Severity human_value must be between 0.0 and 1.0",
                    400,
                )

        url, key = self._require_configured()

        try:
            report_resp = httpx.patch(
                f"{url}/rest/v1/reports",
                headers=self._headers(key, prefer="return=representation"),
                params={"id": f"eq.{report_id}"},
                json={field: update_value},
                timeout=self._timeout,
            )
            report_resp.raise_for_status()
            updated_rows = report_resp.json()
        except httpx.HTTPError as exc:
            logger.error("Failed to update report %s with AI feedback: %s", report_id, exc)
            raise APIError(
                "DATABASE_ERROR",
                "Failed to update report with AI feedback",
                502,
            ) from exc

        if not isinstance(updated_rows, list) or not updated_rows:
            raise APIError("REPORT_NOT_FOUND", "Report not found", 404)

        feedback_payload = {
            "report_id": report_id,
            "field": field,
            "ai_value": ai_value,
            "human_value": human_value,
            "volunteer_id": volunteer_id,
        }
        try:
            fb_resp = httpx.post(
                f"{url}/rest/v1/ai_feedback",
                headers=self._headers(key, prefer="return=representation"),
                json=feedback_payload,
                timeout=self._timeout,
            )
            fb_resp.raise_for_status()
            fb_rows = fb_resp.json()
        except httpx.HTTPError as exc:
            logger.error("Failed to insert ai_feedback for %s: %s", report_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to store AI feedback", 502) from exc

        row = fb_rows[0] if isinstance(fb_rows, list) and fb_rows else fb_rows
        if not isinstance(row, dict):
            raise APIError("DATABASE_ERROR", "Unexpected response from ai_feedback insert", 502)
        return row

    def confirm_duplicate(
        self,
        report_id: str,
        duplicate_of: str,
        action: str,
        volunteer_id: str,
    ) -> dict[str, Any]:
        """Merge or unmerge a duplicate report link via confirm_duplicate_atomic RPC."""
        url, key = self._require_configured()
        payload = {
            "p_report_id": report_id,
            "p_duplicate_of": duplicate_of,
            "p_action": action,
            "p_volunteer_id": volunteer_id,
        }
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/confirm_duplicate_atomic",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.error("Failed to call confirm_duplicate_atomic: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to confirm duplicate link", 502) from exc

        if resp.status_code >= 400:
            err_text = resp.text or ""
            if "REPORT_NOT_FOUND" in err_text:
                raise APIError("REPORT_NOT_FOUND", "Report not found", 404)
            if "INVALID_DUPLICATE_TARGET" in err_text:
                raise APIError(
                    "VALIDATION_ERROR",
                    "Cannot mark a report as a duplicate of itself",
                    400,
                )
            if "INVALID_DUPLICATE_ACTION" in err_text:
                raise APIError("VALIDATION_ERROR", "Invalid duplicate action", 400)
            logger.error("confirm_duplicate_atomic returned %s: %s", resp.status_code, err_text)
            raise APIError("DATABASE_ERROR", "Failed to confirm duplicate link", 502)

        data = resp.json()
        row = data[0] if isinstance(data, list) and data else data
        if not isinstance(row, dict) or "report_id" not in row:
            raise APIError(
                "DATABASE_ERROR",
                "Unexpected response from confirm_duplicate_atomic",
                502,
            )
        return {
            "report_id": str(row["report_id"]),
            "duplicate_of": str(row.get("duplicate_of", duplicate_of)),
            "action": str(row.get("action", action)),
            "link_status": str(
                row.get("link_status", "confirmed" if action == "merge" else "rejected")
            ),
        }

    def list_my_reports(
        self,
        *,
        reporter_id: str,
        page: int = 1,
        per_page: int = 20,
    ) -> tuple[list[dict[str, Any]], int]:
        """List reports submitted by a specific reporter."""
        url, key = self._require_configured()
        params: dict[str, str | int] = {
            "reporter_id": f"eq.{reporter_id}",
            "select": (
                "id,description,species,condition,severity,ai_confidence,"
                "is_ai_suggestion,ai_rescue_brief,coarse_location,address_label,"
                "status,escalated_at,alert_radius_km,created_at,report_images(storage_path)"
            ),
            "order": "created_at.desc",
            "limit": per_page,
            "offset": (page - 1) * per_page,
        }
        try:
            resp = httpx.get(
                f"{url}/rest/v1/reports",
                headers=self._headers(key, prefer="count=exact"),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to list my reports for %s: %s", reporter_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to list user reports", 502) from exc

        total = _parse_content_range_total(resp.headers.get("Content-Range"), len(rows))
        normalized: list[dict[str, Any]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            coarse = _parse_exact_geo_point(row.get("coarse_location"))
            if coarse is None:
                continue
            raw_images = row.get("report_images")
            image_urls = (
                [
                    str(img["storage_path"])
                    for img in raw_images
                    if isinstance(img, dict) and img.get("storage_path")
                ]
                if isinstance(raw_images, list)
                else (row.get("image_urls") or [])
            )
            normalized.append(
                {
                    "id": str(row["id"]),
                    "description": row.get("description"),
                    "species": row.get("species"),
                    "condition": row["condition"],
                    "severity": row.get("severity"),
                    "ai_confidence": row.get("ai_confidence"),
                    "is_ai_suggestion": bool(row.get("is_ai_suggestion", True)),
                    "ai_rescue_brief": row.get("ai_rescue_brief"),
                    "coarse_location": coarse,
                    "address_label": row.get("address_label"),
                    "status": row["status"],
                    "image_urls": image_urls,
                    "escalated_at": (
                        str(row["escalated_at"]) if row.get("escalated_at") is not None else None
                    ),
                    "alert_radius_km": (
                        float(row["alert_radius_km"])
                        if row.get("alert_radius_km") is not None
                        else None
                    ),
                    "created_at": str(row["created_at"]),
                }
            )
        return normalized, total

    def list_my_cases(
        self,
        *,
        volunteer_id: str,
        page: int = 1,
        per_page: int = 20,
    ) -> tuple[list[dict[str, Any]], int]:
        """List rescue cases accepted by a verified volunteer via rescue_assignments."""
        url, key = self._require_configured()
        params: dict[str, str | int] = {
            "volunteer_id": f"eq.{volunteer_id}",
            "select": (
                "report_id,accepted_at,completed_at,"
                "reports(id,description,species,condition,severity,ai_confidence,"
                "is_ai_suggestion,ai_rescue_brief,location,coarse_location,address_label,"
                "status,escalated_at,alert_radius_km,created_at,report_images(storage_path))"
            ),
            "order": "accepted_at.desc",
            "limit": per_page,
            "offset": (page - 1) * per_page,
        }
        try:
            resp = httpx.get(
                f"{url}/rest/v1/rescue_assignments",
                headers=self._headers(key, prefer="count=exact"),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            assignment_rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to list my cases for %s: %s", volunteer_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to list volunteer cases", 502) from exc

        total = _parse_content_range_total(
            resp.headers.get("Content-Range"), len(assignment_rows)
        )
        rows = [
            ar["reports"]
            for ar in assignment_rows
            if isinstance(ar, dict) and isinstance(ar.get("reports"), dict)
        ]
        normalized: list[dict[str, Any]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            exact = _parse_exact_geo_point(row.get("location"))
            coarse = _parse_exact_geo_point(row.get("coarse_location"))
            if coarse is None and exact is not None:
                coarse = coarsen_coordinates(exact["lat"], exact["lng"], seed=str(row["id"]))
            if exact is None or coarse is None:
                continue
            raw_images = row.get("report_images")
            image_urls = (
                [
                    str(img["storage_path"])
                    for img in raw_images
                    if isinstance(img, dict) and img.get("storage_path")
                ]
                if isinstance(raw_images, list)
                else (row.get("image_urls") or [])
            )
            normalized.append(
                {
                    "id": str(row["id"]),
                    "description": row.get("description"),
                    "species": row.get("species"),
                    "condition": row["condition"],
                    "severity": row.get("severity"),
                    "ai_confidence": row.get("ai_confidence"),
                    "is_ai_suggestion": bool(row.get("is_ai_suggestion", True)),
                    "ai_rescue_brief": row.get("ai_rescue_brief"),
                    "coarse_location": coarse,
                    "exact_location": exact,
                    "address_label": row.get("address_label"),
                    "status": row["status"],
                    "image_urls": image_urls,
                    "escalated_at": (
                        str(row["escalated_at"]) if row.get("escalated_at") is not None else None
                    ),
                    "alert_radius_km": (
                        float(row["alert_radius_km"])
                        if row.get("alert_radius_km") is not None
                        else None
                    ),
                    "created_at": str(row["created_at"]),
                }
            )
        return normalized, total

    def register_volunteer(
        self,
        *,
        user_id: str,
        role: str,
        full_name: str,
        phone: str | None = None,
        organization_name: str | None = None,
        area: str | None = None,
        proof_note: str | None = None,
        language: str = "en",
    ) -> dict[str, Any]:
        """Register or update a volunteer/organization profile without revoking verification."""
        url, key = self._require_configured()

        # Preserve existing verification status so idempotent syncs never demote an approved rescuer
        already_verified = False
        existing_role: str | None = None
        try:
            existing_resp = httpx.get(
                f"{url}/rest/v1/profiles",
                headers=self._headers(key),
                params={"id": f"eq.{user_id}", "select": "role,is_verified", "limit": 1},
                timeout=self._timeout,
            )
            if existing_resp.status_code < 400:
                existing_rows = existing_resp.json()
                if isinstance(existing_rows, list) and existing_rows:
                    ex = existing_rows[0]
                    if isinstance(ex, dict):
                        already_verified = bool(ex.get("is_verified"))
                        existing_role = str(ex.get("role") or "")
        except httpx.HTTPError:
            pass

        org_id: str | None = None
        if organization_name:
            org_payload: dict[str, Any] = {
                "name": organization_name,
                "is_verified": already_verified,
            }
            if phone is not None:
                org_payload["phone"] = phone
            try:
                org_resp = httpx.post(
                    f"{url}/rest/v1/organizations",
                    headers=self._headers(key, prefer="return=representation"),
                    json=org_payload,
                    timeout=self._timeout,
                )
                org_resp.raise_for_status()
                org_rows = org_resp.json()
                org_row = org_rows[0] if isinstance(org_rows, list) and org_rows else org_rows
                if isinstance(org_row, dict) and org_row.get("id"):
                    org_id = str(org_row["id"])
            except httpx.HTTPError as exc:
                logger.error("Failed to create organization record: %s", exc)
                raise APIError("DATABASE_ERROR", "Failed to register organization", 502) from exc

        preserved_verified = already_verified and existing_role in {
            "volunteer",
            "organization",
            "admin",
        }
        profile_payload: dict[str, Any] = {
            "id": user_id,
            "role": existing_role if existing_role == "admin" else role,
            "full_name": full_name,
            "is_verified": preserved_verified,
            "language": language,
        }
        if phone is not None:
            profile_payload["phone"] = phone
        if org_id is not None:
            profile_payload["org_id"] = org_id
        if area is not None:
            profile_payload["area"] = area
        if proof_note is not None:
            profile_payload["proof_note"] = proof_note

        try:
            resp = httpx.post(
                f"{url}/rest/v1/profiles",
                headers=self._headers(
                    key,
                    prefer="resolution=merge-duplicates,return=representation",
                ),
                params={"on_conflict": "id"},
                json=profile_payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
            row = rows[0] if isinstance(rows, list) and rows else rows
            if not isinstance(row, dict):
                raise APIError("DATABASE_ERROR", "Unexpected response from profiles upsert", 502)
            return row
        except httpx.HTTPError as exc:
            logger.error("Failed to register volunteer profile %s: %s", user_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to register volunteer profile", 502) from exc

    def update_volunteer_availability(
        self,
        *,
        user_id: str,
        is_on_duty: bool,
        share_location: bool | None = None,
        lat: float | None = None,
        lng: float | None = None,
    ) -> dict[str, Any]:
        """Update volunteer duty status and optional last known coordinates."""
        url, key = self._require_configured()
        payload: dict[str, Any] = {"is_on_duty": is_on_duty}
        if share_location is False:
            payload["last_lat"] = None
            payload["last_lng"] = None
            payload["last_location_at"] = None
        elif lat is not None and lng is not None:
            payload["last_lat"] = lat
            payload["last_lng"] = lng
            payload["last_location_at"] = datetime.now(UTC).isoformat()

        try:
            resp = httpx.patch(
                f"{url}/rest/v1/profiles",
                headers=self._headers(key, prefer="return=representation"),
                params={"id": f"eq.{user_id}"},
                json=payload,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
        except httpx.HTTPError as exc:
            logger.error("Failed to update availability for %s: %s", user_id, exc)
            raise APIError(
                "DATABASE_ERROR", "Failed to update volunteer availability", 502
            ) from exc

        if not isinstance(rows, list) or not rows:
            raise APIError("PROFILE_NOT_FOUND", "Volunteer profile not found", 404)
        return rows[0]

    def get_volunteer_profile(self, *, user_id: str) -> dict[str, Any] | None:
        """Fetch the authenticated user's volunteer profile status and duty state."""
        url, key = self._require_configured()
        try:
            resp = httpx.get(
                f"{url}/rest/v1/profiles",
                headers=self._headers(key),
                params={
                    "id": f"eq.{user_id}",
                    "select": "id,role,full_name,is_verified,is_on_duty,area",
                    "limit": 1,
                },
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
            if isinstance(rows, list) and rows and isinstance(rows[0], dict):
                return rows[0]
            return None
        except httpx.HTTPError as exc:
            logger.error("Failed to fetch volunteer profile %s: %s", user_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to load profile", 502) from exc

    def list_volunteers(self, *, status: str | None = None) -> list[dict[str, Any]]:
        """List volunteer and organization profiles with email for admin review."""
        url, key = self._require_configured()
        params: dict[str, str] = {
            "role": "in.(volunteer,organization)",
            "select": (
                "id,role,full_name,phone,org_id,is_verified,is_on_duty,"
                "area,proof_note,language,created_at,organizations(name)"
            ),
            "order": "created_at.desc",
        }
        if status == "pending":
            params["is_verified"] = "eq.false"
        elif status == "verified":
            params["is_verified"] = "eq.true"

        try:
            resp = httpx.get(
                f"{url}/rest/v1/profiles",
                headers=self._headers(key),
                params=params,
                timeout=self._timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            rows = data if isinstance(data, list) else []
        except httpx.HTTPError as exc:
            logger.error("Failed to list volunteers: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to list volunteers", 502) from exc

        # Enrich with email and user_metadata fallback from Auth Admin API
        email_by_id: dict[str, str] = {}
        meta_by_id: dict[str, dict[str, Any]] = {}
        try:
            auth_resp = httpx.get(
                f"{url}/auth/v1/admin/users",
                headers=self._headers(key),
                params={"per_page": "200"},
                timeout=self._timeout,
            )
            if auth_resp.status_code < 400:
                users_list = auth_resp.json().get("users", [])
                if isinstance(users_list, list):
                    for u in users_list:
                        if isinstance(u, dict) and u.get("id"):
                            uid = str(u["id"])
                            if u.get("email"):
                                email_by_id[uid] = str(u["email"])
                            if isinstance(u.get("user_metadata"), dict):
                                meta_by_id[uid] = u["user_metadata"]
        except httpx.HTTPError:
            pass

        enriched: list[dict[str, Any]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            item = dict(row)
            uid = str(item.get("id") or "")
            org = item.pop("organizations", None)
            if isinstance(org, dict) and org.get("name"):
                item["organization_name"] = str(org["name"])
            if uid in email_by_id:
                item["email"] = email_by_id[uid]
            meta = meta_by_id.get(uid) or {}
            if not item.get("phone") and meta.get("phone"):
                item["phone"] = str(meta["phone"])
            if not item.get("area") and meta.get("area"):
                item["area"] = str(meta["area"])
            if not item.get("proof_note") and meta.get("proof_note"):
                item["proof_note"] = str(meta["proof_note"])
            if not item.get("organization_name") and meta.get("organization_name"):
                item["organization_name"] = str(meta["organization_name"])
            enriched.append(item)
        return enriched

    def verify_volunteer(self, *, profile_id: str, is_verified: bool) -> dict[str, Any]:
        """Approve or reject a volunteer/organization via admin_set_volunteer_verification RPC."""
        url, key = self._require_configured()
        payload: dict[str, Any] = {
            "p_profile_id": profile_id,
            "p_is_verified": is_verified,
        }
        if not is_verified:
            payload["p_role"] = "public_user"
        try:
            resp = httpx.post(
                f"{url}/rest/v1/rpc/admin_set_volunteer_verification",
                headers=self._headers(key),
                json=payload,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.error("Failed to call admin_set_volunteer_verification: %s", exc)
            raise APIError("DATABASE_ERROR", "Failed to update verification status", 502) from exc

        if resp.status_code >= 400:
            err_text = resp.text or ""
            if "PROFILE_NOT_FOUND" in err_text:
                raise APIError("PROFILE_NOT_FOUND", "Volunteer profile not found", 404)
            logger.error(
                "admin_set_volunteer_verification returned %s: %s", resp.status_code, err_text
            )
            raise APIError("DATABASE_ERROR", "Failed to update verification status", 502)

        data = resp.json()
        row = data[0] if isinstance(data, list) and data else data
        if not isinstance(row, dict) or "id" not in row:
            raise APIError("PROFILE_NOT_FOUND", "Volunteer profile not found", 404)

        # Sync app_metadata.role and user_metadata in Supabase Auth so JWT updates on refresh
        target_role = str(row.get("role") or "volunteer") if is_verified else "public_user"
        auth_patch: dict[str, Any] = {"app_metadata": {"role": target_role}}
        if not is_verified:
            auth_patch["user_metadata"] = {
                "role": "public_user",
                "pending_verification": False,
            }
        try:
            httpx.put(
                f"{url}/auth/v1/admin/users/{profile_id}",
                headers=self._headers(key),
                json=auth_patch,
                timeout=self._timeout,
            )
        except httpx.HTTPError as exc:
            logger.warning("Failed to sync auth metadata for %s: %s", profile_id, exc)
        return row

    def remove_volunteer(self, *, profile_id: str) -> dict[str, Any]:
        """Remove a volunteer/organization from the roster (demotes to public_user)."""
        row = self.verify_volunteer(profile_id=profile_id, is_verified=False)
        url, key = self._require_configured()
        try:
            httpx.patch(
                f"{url}/rest/v1/profiles",
                headers=self._headers(key),
                params={"id": f"eq.{profile_id}"},
                json={
                    "is_on_duty": False,
                    "last_lat": None,
                    "last_lng": None,
                    "last_location_at": None,
                },
                timeout=self._timeout,
            )
        except httpx.HTTPError:
            pass
        return row

    def is_user_verified_rescuer(self, user_id: str) -> bool:
        """Return True iff user is verified with role in (volunteer, organization, admin)."""
        url, key = self._require_configured()
        try:
            resp = httpx.get(
                f"{url}/rest/v1/profiles",
                headers=self._headers(key),
                params={
                    "id": f"eq.{user_id}",
                    "select": "role,is_verified",
                    "limit": 1,
                },
                timeout=self._timeout,
            )
            resp.raise_for_status()
            rows = resp.json()
        except httpx.HTTPError as exc:
            logger.error("Failed to check rescuer verification for %s: %s", user_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to verify rescuer status", 502) from exc

        if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
            return False

        profile = rows[0]
        return bool(profile.get("is_verified")) and profile.get("role") in {
            "volunteer",
            "organization",
            "admin",
        }

    def delete_user_account(self, user_id: str) -> None:
        """Release active volunteer assignments and permanently delete the Supabase Auth user."""
        url, key = self._require_configured()
        try:
            assign_resp = httpx.get(
                f"{url}/rest/v1/rescue_assignments",
                headers=self._headers(key),
                params={
                    "volunteer_id": f"eq.{user_id}",
                    "select": "report_id",
                },
                timeout=self._timeout,
            )
            assign_resp.raise_for_status()
            assignments = assign_resp.json()
            report_ids = [
                row["report_id"]
                for row in assignments
                if isinstance(row, dict) and isinstance(row.get("report_id"), str)
            ]
            if report_ids:
                ids_filter = ",".join(report_ids)
                httpx.patch(
                    f"{url}/rest/v1/reports",
                    headers=self._headers(key),
                    params={
                        "id": f"in.({ids_filter})",
                        "status": "in.(accepted,in_progress)",
                    },
                    json={"status": "pending"},
                    timeout=self._timeout,
                ).raise_for_status()

            del_resp = httpx.delete(
                f"{url}/auth/v1/admin/users/{user_id}",
                headers=self._headers(key),
                timeout=self._timeout,
            )
            del_resp.raise_for_status()
        except httpx.HTTPError as exc:
            logger.error("Failed to delete user account %s: %s", user_id, exc)
            raise APIError("DATABASE_ERROR", "Failed to delete user account", 502) from exc


_default_client: SupabaseClient | None = None
_client_lock = threading.Lock()


def get_supabase_client() -> SupabaseClient:
    """Return the process-wide SupabaseClient singleton."""
    global _default_client
    with _client_lock:
        if _default_client is None:
            _default_client = SupabaseClient()
        return _default_client
