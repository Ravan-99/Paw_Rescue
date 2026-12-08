"""Tests for live tracking, case release, and cached routing endpoints."""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import jwt
import pytest
from flask import Flask

from app import create_app
from app.errors import APIError
from app.services.routing import clear_route_cache, haversine_km
from app.services.supabase_client import SupabaseClient

TEST_JWT_SECRET = "test-super-secret-jwt-key-at-least-32-bytes"


def _make_token(sub: str = "vol-1", role: str = "volunteer") -> str:
    payload: dict[str, Any] = {
        "sub": sub,
        "aud": "authenticated",
        "role": "authenticated",
        "app_metadata": {"role": role},
        "exp": datetime.now(UTC) + timedelta(hours=1),
    }
    return jwt.encode(payload, TEST_JWT_SECRET, algorithm="HS256")


@pytest.fixture()
def app() -> Flask:
    clear_route_cache()
    return create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_JWT_AUDIENCE": "authenticated",
            "AI_ENABLED": False,
            "ORS_API_KEY": "",
            "ROUTING_CACHE_TTL_SECONDS": 60,
        }
    )


def test_live_location_requires_auth_and_rescuer_role(app: Flask) -> None:
    client = app.test_client()

    unauth = client.post(
        "/api/reports/rep-1/live-location",
        json={"lat": 23.81, "lng": 90.41},
    )
    assert unauth.status_code == 401

    public_token = _make_token(sub="citizen-1", role="public_user")
    forbidden = client.post(
        "/api/reports/rep-1/live-location",
        headers={"Authorization": f"Bearer {public_token}"},
        json={"lat": 23.81, "lng": 90.41},
    )
    assert forbidden.status_code == 403
    assert forbidden.get_json()["error"]["code"] == "FORBIDDEN"


@pytest.mark.parametrize(
    "bad_payload",
    [
        {"lat": 91.0, "lng": 90.41},
        {"lat": -90.1, "lng": 90.41},
        {"lat": 23.81, "lng": 181.0},
        {"lat": 23.81, "lng": -180.5},
        {"lat": 23.81, "lng": 90.41, "heading": -1.0},
        {"lat": 23.81, "lng": 90.41, "heading": 360.5},
        {"lat": 23.81, "lng": 90.41, "speed": -0.5},
        {"lat": 23.81, "lng": 90.41, "accuracy": -2.0},
        {"lat": 23.81, "lng": 90.41, "transport_mode": "helicopter"},
    ],
)
def test_live_location_validates_coords_heading_speed_and_mode(
    app: Flask,
    bad_payload: dict[str, Any],
) -> None:
    client = app.test_client()
    vol_token = _make_token(sub="vol-1", role="volunteer")
    resp = client.post(
        "/api/reports/rep-1/live-location",
        headers={"Authorization": f"Bearer {vol_token}"},
        json=bad_payload,
    )
    assert resp.status_code == 400
    assert resp.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_live_location_maps_stale_timestamp_rate_limit_and_success(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class StubSupabase:
        def upsert_volunteer_live_location(self, **kwargs: Any) -> dict[str, Any]:
            if kwargs["case_id"] == "rep-stale":
                raise APIError("STALE_TIMESTAMP", "Stale timestamp", 409)
            if kwargs["case_id"] == "rep-rate":
                raise APIError("RATE_LIMITED", "Too fast", 429)
            if kwargs["case_id"] == "rep-unassigned":
                raise APIError("FORBIDDEN", "Not assigned", 403)
            if kwargs["case_id"] == "rep-closed":
                raise APIError("INVALID_STATE", "Invalid status", 409)
            return {
                "case_id": kwargs["case_id"],
                "volunteer_id": kwargs["volunteer_id"],
                "lat": kwargs["lat"],
                "lng": kwargs["lng"],
                "heading": kwargs["heading"],
                "speed": kwargs["speed"],
                "accuracy": kwargs["accuracy"],
                "transport_mode": kwargs["transport_mode"],
                "is_paused": kwargs["is_paused"],
                "arrived_at": "2026-12-08T08:10:00Z" if kwargs["arrived"] else None,
                "client_ts": kwargs["client_ts"] or "2026-12-08T08:09:00Z",
                "updated_at": "2026-12-08T08:09:01Z",
            }

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()
    vol_token = _make_token(sub="vol-1", role="volunteer")

    resp_stale = client.post(
        "/api/reports/rep-stale/live-location",
        headers={"Authorization": f"Bearer {vol_token}"},
        json={"lat": 23.81, "lng": 90.41},
    )
    assert resp_stale.status_code == 409
    assert resp_stale.get_json()["error"]["code"] == "STALE_TIMESTAMP"

    resp_rate = client.post(
        "/api/reports/rep-rate/live-location",
        headers={"Authorization": f"Bearer {vol_token}"},
        json={"lat": 23.81, "lng": 90.41},
    )
    assert resp_rate.status_code == 429
    assert resp_rate.get_json()["error"]["code"] == "RATE_LIMITED"

    resp_unassigned = client.post(
        "/api/reports/rep-unassigned/live-location",
        headers={"Authorization": f"Bearer {vol_token}"},
        json={"lat": 23.81, "lng": 90.41},
    )
    assert resp_unassigned.status_code == 403
    assert resp_unassigned.get_json()["error"]["code"] == "FORBIDDEN"

    resp_closed = client.post(
        "/api/reports/rep-closed/live-location",
        headers={"Authorization": f"Bearer {vol_token}"},
        json={"lat": 23.81, "lng": 90.41},
    )
    assert resp_closed.status_code == 409
    assert resp_closed.get_json()["error"]["code"] == "INVALID_STATE"

    resp_ok = client.post(
        "/api/reports/rep-active/live-location",
        headers={"Authorization": f"Bearer {vol_token}"},
        json={
            "lat": 23.8105,
            "lng": 90.4125,
            "heading": 120.0,
            "speed": 6.2,
            "accuracy": 8.5,
            "transport_mode": "rickshaw",
            "is_paused": False,
            "arrived": True,
            "client_ts": "2026-12-08T08:09:00Z",
        },
    )
    assert resp_ok.status_code == 200
    data = resp_ok.get_json()
    assert data["live_location"]["case_id"] == "rep-active"
    assert data["live_location"]["transport_mode"] == "rickshaw"
    assert data["live_location"]["arrived_at"] == "2026-12-08T08:10:00Z"
    assert data["request_id"]


def test_live_state_authorization_and_privacy(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    report_state = {"status": "Accepted"}
    live_row = {
        "case_id": "rep-1",
        "volunteer_id": "vol-assigned",
        "lat": 23.811,
        "lng": 90.413,
        "heading": 45.0,
        "speed": 5.0,
        "accuracy": 10.0,
        "transport_mode": "bike",
        "is_paused": False,
        "arrived_at": None,
        "client_ts": "2026-12-08T08:00:00Z",
        "updated_at": "2026-12-08T08:00:02Z",
    }

    class StubSupabase:
        def get_report_by_id(self, report_id: str) -> dict[str, Any] | None:
            if report_id != "rep-1":
                return None
            return {
                "id": "rep-1",
                "reporter_id": "reporter-1",
                "status": report_state["status"],
                "coarse_location": {"lat": 23.812, "lng": 90.412},
                "exact_location": {"lat": 23.8103, "lng": 90.4125},
                "condition": "injured",
                "created_at": "2026-12-08T07:50:00Z",
            }

        def get_assigned_volunteer_info(self, report_id: str) -> dict[str, Any] | None:
            return {
                "id": "vol-assigned",
                "first_name": "Ayesha",
                "is_verified": True,
                "role": "volunteer",
            }

        def get_volunteer_live_location(self, case_id: str) -> dict[str, Any] | None:
            return live_row

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # Unauthenticated -> 401
    assert client.get("/api/reports/rep-1/live-state").status_code == 401

    # Unrelated citizen -> 403
    other_citizen = _make_token(sub="citizen-other", role="public_user")
    assert (
        client.get(
            "/api/reports/rep-1/live-state",
            headers={"Authorization": f"Bearer {other_citizen}"},
        ).status_code
        == 403
    )

    # Unassigned volunteer -> 403
    other_vol = _make_token(sub="vol-other", role="volunteer")
    assert (
        client.get(
            "/api/reports/rep-1/live-state",
            headers={"Authorization": f"Bearer {other_vol}"},
        ).status_code
        == 403
    )

    # Reporter -> 200, gets live_location & coarse_location, NO exact_location, NO phone
    reporter_token = _make_token(sub="reporter-1", role="public_user")
    resp_reporter = client.get(
        "/api/reports/rep-1/live-state",
        headers={"Authorization": f"Bearer {reporter_token}"},
    )
    assert resp_reporter.status_code == 200
    rep_json = resp_reporter.get_json()
    assert rep_json["exact_location"] is None
    assert rep_json["coarse_location"] == {"lat": 23.812, "lng": 90.412}
    assert rep_json["live_location"]["lat"] == pytest.approx(23.811)
    assert rep_json["assigned_volunteer"] == {
        "id": "vol-assigned",
        "first_name": "Ayesha",
        "is_verified": True,
        "role": "volunteer",
    }
    assert "phone" not in rep_json["assigned_volunteer"]

    # Assigned volunteer -> 200, includes exact_location
    assigned_token = _make_token(sub="vol-assigned", role="volunteer")
    resp_vol = client.get(
        "/api/reports/rep-1/live-state",
        headers={"Authorization": f"Bearer {assigned_token}"},
    )
    assert resp_vol.status_code == 200
    assert resp_vol.get_json()["exact_location"] == {"lat": 23.8103, "lng": 90.4125}

    # Admin -> 200, includes exact_location
    admin_token = _make_token(sub="admin-1", role="admin")
    resp_admin = client.get(
        "/api/reports/rep-1/live-state",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert resp_admin.status_code == 200
    assert resp_admin.get_json()["exact_location"] == {"lat": 23.8103, "lng": 90.4125}

    # Non-active status (Rescued) -> live_location must be None
    report_state["status"] = "Rescued"
    resp_rescued = client.get(
        "/api/reports/rep-1/live-state",
        headers={"Authorization": f"Bearer {reporter_token}"},
    )
    assert resp_rescued.status_code == 200
    assert resp_rescued.get_json()["live_location"] is None


def test_release_report_endpoint_and_validation(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    class StubSupabase:
        def release_report(
            self,
            *,
            report_id: str,
            volunteer_id: str,
            reason: str | None = None,
        ) -> dict[str, Any]:
            captured.update(
                {"report_id": report_id, "volunteer_id": volunteer_id, "reason": reason}
            )
            if volunteer_id != "vol-assigned":
                raise APIError("FORBIDDEN", "Not assigned", 403)
            return {"id": report_id, "status": "Pending"}

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # public_user -> 403
    public_token = _make_token(sub="citizen-1", role="public_user")
    assert (
        client.post(
            "/api/reports/rep-1/release",
            headers={"Authorization": f"Bearer {public_token}"},
        ).status_code
        == 403
    )

    # Assigned volunteer with empty body -> 200
    assigned_token = _make_token(sub="vol-assigned", role="volunteer")
    resp_empty = client.post(
        "/api/reports/rep-1/release",
        headers={"Authorization": f"Bearer {assigned_token}"},
    )
    assert resp_empty.status_code == 200
    assert resp_empty.get_json()["status"] == "Pending"
    assert captured["reason"] is None

    # Assigned volunteer with reason -> 200
    resp_reason = client.post(
        "/api/reports/rep-1/release",
        headers={"Authorization": f"Bearer {assigned_token}"},
        json={"reason": "Flat tire on rescue bike"},
    )
    assert resp_reason.status_code == 200
    assert captured["reason"] == "Flat tire on rescue bike"

    # Overlong reason (>300 chars) -> 400
    resp_too_long = client.post(
        "/api/reports/rep-1/release",
        headers={"Authorization": f"Bearer {assigned_token}"},
        json={"reason": "x" * 301},
    )
    assert resp_too_long.status_code == 400


def test_supabase_client_live_tracking_rpc_mapping_and_auto_clear(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sb = SupabaseClient(url="https://example.supabase.co", service_role_key="service-key")

    # 1. Error mapping on upsert_volunteer_live_location
    for rpc_err, expected_status, expected_code in [
        ("NOT_ASSIGNED", 403, "FORBIDDEN"),
        ("STALE_TIMESTAMP", 409, "STALE_TIMESTAMP"),
        ("RATE_LIMITED", 429, "RATE_LIMITED"),
        ("INVALID_STATUS", 409, "INVALID_STATE"),
        ("REPORT_NOT_FOUND", 404, "REPORT_NOT_FOUND"),
    ]:

        def mock_err(url: str, *, _err: str = rpc_err, **kwargs: Any) -> httpx.Response:
            return httpx.Response(
                400,
                json={"message": _err},
                request=httpx.Request("POST", url),
            )

        monkeypatch.setattr(httpx, "post", mock_err)
        with pytest.raises(APIError) as exc_info:
            sb.upsert_volunteer_live_location(
                case_id="rep-1",
                volunteer_id="vol-1",
                lat=23.81,
                lng=90.41,
            )
        assert exc_info.value.status_code == expected_status
        assert exc_info.value.code == expected_code

    # 2. update_report_status clears volunteer_live_location on Rescued and Cancelled
    deleted_cases: list[str] = []

    def mock_status_post(url: str, **kwargs: Any) -> httpx.Response:
        new_status = kwargs["json"]["p_new_status"]
        return httpx.Response(
            200,
            json=[{"id": "rep-1", "old_status": "Accepted", "new_status": new_status}],
            request=httpx.Request("POST", url),
        )

    def mock_delete(url: str, **kwargs: Any) -> httpx.Response:
        if "volunteer_live_location" in url:
            deleted_cases.append(kwargs["params"]["case_id"])
        return httpx.Response(204, request=httpx.Request("DELETE", url))

    monkeypatch.setattr(httpx, "post", mock_status_post)
    monkeypatch.setattr(httpx, "delete", mock_delete)

    sb.update_report_status("rep-1", "In Progress", "vol-1", None)
    assert deleted_cases == []

    sb.update_report_status("rep-1", "Rescued", "vol-1", None)
    sb.update_report_status("rep-1", "Cancelled", "vol-1", None)
    assert deleted_cases == ["eq.rep-1", "eq.rep-1"]

    # 3. get_assigned_volunteer_info returns first_name only and never selects phone
    captured_select: dict[str, Any] = {}

    def mock_get_assign(url: str, **kwargs: Any) -> httpx.Response:
        captured_select["params"] = kwargs.get("params")
        return httpx.Response(
            200,
            json=[
                {
                    "volunteer_id": "vol-1",
                    "accepted_at": "2026-12-08T08:00:00Z",
                    "completed_at": None,
                    "profiles": {
                        "id": "vol-1",
                        "full_name": "Rafiqul Islam",
                        "is_verified": True,
                        "role": "volunteer",
                    },
                }
            ],
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(httpx, "get", mock_get_assign)
    info = sb.get_assigned_volunteer_info("rep-1")
    assert info == {
        "id": "vol-1",
        "first_name": "Rafiqul",
        "is_verified": True,
        "role": "volunteer",
    }
    assert "phone" not in str(captured_select["params"]["select"])


def test_route_endpoint_validation(app: Flask) -> None:
    client = app.test_client()

    assert client.get("/api/route").status_code == 400
    assert (
        client.get("/api/route?from_lat=95&from_lng=90.4&to_lat=23.8&to_lng=90.4").status_code
        == 400
    )
    assert (
        client.get("/api/route?from_lat=23.8&from_lng=190&to_lat=23.8&to_lng=90.4").status_code
        == 400
    )
    assert (
        client.get(
            "/api/route?from_lat=23.8&from_lng=90.4&to_lat=23.81&to_lng=90.41&mode=plane"
        ).status_code
        == 400
    )


def test_route_endpoint_ors_mocked_and_never_logs_key(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    clear_route_cache()
    secret_ors_key = "ors-super-secret-api-key-12345"
    app = create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "ORS_API_KEY": secret_ors_key,
            "ROUTING_CACHE_TTL_SECONDS": 60,
        }
    )

    calls: list[dict[str, Any]] = []

    def fake_ors_post(url: str, **kwargs: Any) -> httpx.Response:
        calls.append({"url": url, "headers": kwargs.get("headers")})
        return httpx.Response(
            200,
            json={
                "features": [
                    {
                        "geometry": {
                            "coordinates": [
                                [90.4125, 23.8103],
                                [90.4150, 23.8130],
                                [90.4180, 23.8160],
                            ]
                        },
                        "properties": {"summary": {"distance": 1200.0, "duration": 240.0}},
                    }
                ]
            },
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr("app.services.routing.httpx.post", fake_ors_post)
    client = app.test_client()

    with caplog.at_level(logging.DEBUG):
        resp = client.get(
            "/api/route?from_lat=23.8103&from_lng=90.4125&to_lat=23.8160&to_lng=90.4180&mode=rickshaw"
        )

    assert resp.status_code == 200
    data = resp.get_json()
    assert data["provider"] == "ors"
    assert data["is_approx"] is False
    assert data["cached"] is False
    assert len(data["points"]) == 3
    # Rickshaw uses cycling-regular with 1.25x urban factor -> 240 * 1.25 = 300s (5 min)
    assert data["duration_s"] == 300
    assert data["duration_min"] == 5
    assert "cycling-regular/geojson" in calls[0]["url"]
    assert calls[0]["headers"]["Authorization"] == secret_ors_key
    assert secret_ors_key not in resp.get_data(as_text=True)
    assert secret_ors_key not in caplog.text


def test_route_endpoint_osrm_mocked_and_cache_hit(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clear_route_cache()
    osrm_calls = {"count": 0}

    def fake_osrm_get(url: str, **kwargs: Any) -> httpx.Response:
        osrm_calls["count"] += 1
        assert "router.project-osrm.org/route/v1/driving/" in url
        return httpx.Response(
            200,
            json={
                "routes": [
                    {
                        "distance": 2400.0,
                        "duration": 360.0,
                        "geometry": {
                            "coordinates": [
                                [90.41251, 23.81031],
                                [90.42000, 23.82000],
                            ]
                        },
                    }
                ]
            },
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr("app.services.routing.httpx.get", fake_osrm_get)
    client = app.test_client()

    resp1 = client.get(
        "/api/route?from_lat=23.81031&from_lng=90.41251&to_lat=23.82001&to_lng=90.42001&mode=car"
    )
    assert resp1.status_code == 200
    d1 = resp1.get_json()
    assert d1["provider"] == "osrm"
    assert d1["is_approx"] is False
    assert d1["cached"] is False
    assert osrm_calls["count"] == 1

    # Second request within same 0.0005 deg (~50m) cell and mode -> cache hit
    resp2 = client.get(
        "/api/route?from_lat=23.81039&from_lng=90.41259&to_lat=23.82009&to_lng=90.42009&mode=car"
    )
    assert resp2.status_code == 200
    d2 = resp2.get_json()
    assert d2["cached"] is True
    assert osrm_calls["count"] == 1


def test_route_endpoint_haversine_approx_fallback_mode_speeds(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clear_route_cache()

    def failing_get(url: str, **kwargs: Any) -> Any:
        raise httpx.ConnectTimeout("OSRM unreachable")

    monkeypatch.setattr("app.services.routing.httpx.get", failing_get)
    client = app.test_client()

    from_lat, from_lng = 23.8103, 90.4125
    to_lat, to_lng = 23.8303, 90.4125  # ~2.22 km north
    expected_km = haversine_km(from_lat, from_lng, to_lat, to_lng)

    durations_by_mode: dict[str, int] = {}
    for mode, expected_speed in [
        ("walking", 4.5),
        ("rickshaw", 14.0),
        ("bike", 22.0),
        ("car", 24.0),
    ]:
        resp = client.get(
            f"/api/route?from_lat={from_lat}&from_lng={from_lng}"
            f"&to_lat={to_lat}&to_lng={to_lng}&mode={mode}"
        )
        assert resp.status_code == 200
        data = resp.get_json()
        assert data["is_approx"] is True
        assert data["provider"] == "approx"
        assert data["points"] == [
            {"lat": from_lat, "lng": from_lng},
            {"lat": to_lat, "lng": to_lng},
        ]
        assert data["distance_km"] == pytest.approx(round(expected_km, 2), abs=0.02)
        expected_s = round((expected_km / expected_speed) * 3600.0)
        assert data["duration_s"] == pytest.approx(expected_s, abs=2)
        durations_by_mode[mode] = data["duration_s"]

    assert (
        durations_by_mode["walking"]
        > durations_by_mode["rickshaw"]
        > durations_by_mode["bike"]
        > durations_by_mode["car"]
    )
