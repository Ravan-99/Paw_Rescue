"""Tests for Phase 4 dispatch, report listing, volunteer verification, and geocoding."""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import jwt
import pytest
from flask import Flask

from app import create_app
from app.errors import APIError
from app.routes.geocode import clear_geocode_cache
from app.services.supabase_client import SupabaseClient

TEST_JWT_SECRET = "test-super-secret-jwt-key-at-least-32-bytes"


def _make_token(sub: str = "user-1", role: str = "public_user") -> str:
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
    clear_geocode_cache()
    return create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_JWT_AUDIENCE": "authenticated",
            "AI_ENABLED": False,
            "NOMINATIM_USER_AGENT": "PawRescue-Test/0.1.0",
        }
    )


def test_list_public_reports_returns_coarse_only_and_pagination(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    class StubSupabase:
        def list_public_reports(
            self,
            *,
            status: str | None = None,
            page: int = 1,
            per_page: int = 20,
        ) -> tuple[list[dict[str, Any]], int]:
            captured["status"] = status
            captured["page"] = page
            captured["per_page"] = per_page
            return (
                [
                    {
                        "id": "11111111-1111-1111-1111-111111111111",
                        "description": "Injured puppy near market",
                        "species": "dog",
                        "condition": "injured",
                        "severity": 0.8,
                        "ai_confidence": 0.9,
                        "is_ai_suggestion": True,
                        "coarse_location": {"lat": 23.812, "lng": 90.412},
                        "address_label": "Dhanmondi, Dhaka",
                        "status": "Pending",
                        "image_urls": [],
                        "created_at": "2026-12-05T10:00:00Z",
                    }
                ],
                25,
            )

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())

    client = app.test_client()
    resp = client.get("/api/reports?status=Pending&page=2&per_page=10")

    assert resp.status_code == 200
    assert captured == {"status": "Pending", "page": 2, "per_page": 10}
    data = resp.get_json()
    assert data["page"] == 2
    assert data["per_page"] == 10
    assert data["total"] == 25
    assert len(data["items"]) == 1
    item = data["items"][0]
    assert item["coarse_location"] == {"lat": 23.812, "lng": 90.412}
    assert "exact_location" not in item
    assert "location" not in item
    assert "reporter_id" not in item


def test_nearby_reports_rejects_public_user_and_unverified_volunteer(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = app.test_client()

    # 1. public_user role in JWT -> 403 from @require_role
    public_token = _make_token(sub="citizen-1", role="public_user")
    resp_public = client.get(
        "/api/reports/nearby?lat=23.8103&lng=90.4125",
        headers={"Authorization": f"Bearer {public_token}"},
    )
    assert resp_public.status_code == 403
    assert resp_public.get_json()["error"]["code"] == "FORBIDDEN"

    # 2. volunteer role in JWT, but is_verified=False in DB -> 403 from verified rescuer check
    class UnverifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            assert user_id == "vol-unverified"
            return False

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: UnverifiedSupabase())
    vol_token = _make_token(sub="vol-unverified", role="volunteer")
    resp_unverified = client.get(
        "/api/reports/nearby?lat=23.8103&lng=90.4125",
        headers={"Authorization": f"Bearer {vol_token}"},
    )
    assert resp_unverified.status_code == 403
    assert resp_unverified.get_json()["error"]["code"] == "FORBIDDEN"


def test_nearby_reports_returns_ranked_exact_reports_for_verified_volunteer(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class VerifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

        def escalate_unaccepted_reports(self, **kwargs: Any) -> list[dict[str, Any]]:
            assert kwargs["timeout_minutes"] == 10
            assert kwargs["escalation_radius_km"] == pytest.approx(15.0)
            return []

        def get_nearby_reports(
            self,
            *,
            lat: float,
            lng: float,
            radius_km: float = 10.0,
        ) -> list[dict[str, Any]]:
            assert lat == pytest.approx(23.8103)
            assert lng == pytest.approx(90.4125)
            assert radius_km == pytest.approx(15.0)
            return [
                {
                    "id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                    "description": "Critical injury",
                    "species": "dog",
                    "condition": "injured",
                    "severity": 0.95,
                    "ai_confidence": 0.91,
                    "is_ai_suggestion": True,
                    "ai_rescue_brief": {"model_status": "ok", "urgency": 0.95},
                    "coarse_location": {"lat": 23.812, "lng": 90.412},
                    "exact_location": {"lat": 23.8105, "lng": 90.4129},
                    "address_label": "Road 5, Dhanmondi",
                    "status": "Pending",
                    "image_urls": [],
                    "escalated_at": "2026-12-05T09:11:00Z",
                    "alert_radius_km": 15.0,
                    "created_at": "2026-12-05T09:00:00Z",
                    "distance_km": 0.12,
                    "priority_score": 1.42,
                    "duplicate_candidates": [],
                },
                {
                    "id": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
                    "description": "Needs food",
                    "species": "cat",
                    "condition": "needs_assistance",
                    "severity": 0.4,
                    "ai_confidence": 0.85,
                    "is_ai_suggestion": True,
                    "ai_rescue_brief": None,
                    "coarse_location": {"lat": 23.82, "lng": 90.42},
                    "exact_location": {"lat": 23.8201, "lng": 90.4202},
                    "address_label": "Kalabagan",
                    "status": "Pending",
                    "image_urls": [],
                    "escalated_at": None,
                    "alert_radius_km": 5.0,
                    "created_at": "2026-12-05T09:30:00Z",
                    "distance_km": 1.35,
                    "priority_score": 0.68,
                    "duplicate_candidates": [],
                },
            ]

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: VerifiedSupabase())
    token = _make_token(sub="vol-verified", role="volunteer")
    client = app.test_client()
    resp = client.get(
        "/api/reports/nearby?lat=23.8103&lng=90.4125&radius_km=15",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    data = resp.get_json()
    assert len(data["items"]) == 2
    assert data["items"][0]["priority_score"] > data["items"][1]["priority_score"]
    assert data["items"][0]["exact_location"] == {"lat": 23.8105, "lng": 90.4129}
    assert data["items"][0]["ai_rescue_brief"] == {"model_status": "ok", "urgency": 0.95}
    assert data["items"][0]["escalated_at"] == "2026-12-05T09:11:00Z"
    assert data["items"][0]["alert_radius_km"] == pytest.approx(15.0)


def test_get_report_detail_enforces_exact_location_privacy(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    report_row = {
        "id": "cccccccc-cccc-cccc-cccc-cccccccccccc",
        "reporter_id": "citizen-owner",
        "description": "Stray cat stuck",
        "species": "cat",
        "condition": "needs_assistance",
        "severity": 0.5,
        "ai_confidence": 0.8,
        "is_ai_suggestion": True,
        "coarse_location": {"lat": 23.812, "lng": 90.412},
        "exact_location": {"lat": 23.8103, "lng": 90.4125},
        "address_label": "Dhaka",
        "status": "Pending",
        "image_urls": [],
        "created_at": "2026-12-05T10:00:00Z",
    }

    class StubSupabase:
        def get_report_by_id(self, report_id: str) -> dict[str, Any] | None:
            return report_row if report_id == report_row["id"] else None

        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # Public caller -> no exact_location
    resp_pub = client.get(f"/api/reports/{report_row['id']}")
    assert resp_pub.status_code == 200
    assert "exact_location" not in resp_pub.get_json()["report"]

    # Verified volunteer -> gets exact_location
    vol_token = _make_token(sub="vol-verified", role="volunteer")
    resp_vol = client.get(
        f"/api/reports/{report_row['id']}",
        headers={"Authorization": f"Bearer {vol_token}"},
    )
    assert resp_vol.status_code == 200
    assert resp_vol.get_json()["report"]["exact_location"] == {"lat": 23.8103, "lng": 90.4125}


def test_accept_report_returns_200_and_409_conflict(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    state = {"status": "Pending"}

    class StubSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

        def accept_report(self, *, report_id: str, volunteer_id: str) -> dict[str, Any]:
            if state["status"] != "Pending":
                raise APIError(
                    "REPORT_ALREADY_CLAIMED",
                    "Report has already been accepted or closed",
                    409,
                )
            state["status"] = "Accepted"
            return {"id": report_id, "status": "Accepted"}

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())
    token = _make_token(sub="vol-verified", role="volunteer")
    client = app.test_client()

    resp1 = client.post(
        "/api/reports/dddddddd-dddd-dddd-dddd-dddddddddddd/accept",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp1.status_code == 200
    assert resp1.get_json()["status"] == "Accepted"

    resp2 = client.post(
        "/api/reports/dddddddd-dddd-dddd-dddd-dddddddddddd/accept",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp2.status_code == 409
    assert resp2.get_json()["error"]["code"] == "REPORT_ALREADY_CLAIMED"


def test_volunteer_register_and_admin_verify(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class StubSupabase:
        def register_volunteer(self, **kwargs: Any) -> dict[str, Any]:
            return {
                "id": kwargs["user_id"],
                "role": kwargs["role"],
                "full_name": kwargs["full_name"],
                "phone": kwargs["phone"],
                "is_verified": False,
                "language": kwargs["language"],
            }

        def verify_volunteer(self, *, profile_id: str, is_verified: bool) -> dict[str, Any]:
            return {
                "id": profile_id,
                "role": "volunteer",
                "is_verified": is_verified,
            }

    monkeypatch.setattr("app.routes.volunteers.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # Register as volunteer
    user_token = _make_token(sub="user-42", role="public_user")
    reg_resp = client.post(
        "/api/volunteers/register",
        headers={"Authorization": f"Bearer {user_token}"},
        json={
            "role": "volunteer",
            "full_name": "Ayesha Rahman",
            "phone": "+8801700000000",
            "language": "bn",
        },
    )
    assert reg_resp.status_code == 201
    reg_data = reg_resp.get_json()
    assert reg_data["profile"]["is_verified"] is False
    assert reg_data["profile"]["role"] == "volunteer"

    # Non-admin verify -> 403
    non_admin_resp = client.patch(
        "/api/admin/volunteers/user-42/verify",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"is_verified": True},
    )
    assert non_admin_resp.status_code == 403
    assert non_admin_resp.get_json()["error"]["code"] == "FORBIDDEN"

    # Admin verify -> 200
    admin_token = _make_token(sub="admin-1", role="admin")
    admin_resp = client.patch(
        "/api/admin/volunteers/user-42/verify",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"is_verified": True},
    )
    assert admin_resp.status_code == 200
    assert admin_resp.get_json()["profile"]["is_verified"] is True


def test_reverse_geocode_mocked_cache_hit_and_fallback(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = {"count": 0}

    class StubResponse:
        def __init__(self, payload: dict[str, Any]) -> None:
            self._payload = payload

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict[str, Any]:
            return self._payload

    def fake_get(url: str, **kwargs: Any) -> StubResponse:
        calls["count"] += 1
        assert "nominatim.openstreetmap.org/reverse" in url
        assert kwargs["headers"]["User-Agent"] == "PawRescue-Test/0.1.0"
        assert kwargs["timeout"] == 5.0
        return StubResponse({"display_name": "Dhanmondi, Dhaka, Bangladesh"})

    monkeypatch.setattr("app.routes.geocode.httpx.get", fake_get)
    client = app.test_client()

    # First call hits mocked Nominatim
    resp1 = client.get("/api/geocode/reverse?lat=23.81031&lng=90.41251")
    assert resp1.status_code == 200
    assert resp1.get_json()["address_label"] == "Dhanmondi, Dhaka, Bangladesh"
    assert calls["count"] == 1

    # Second call within 4-decimal rounding hits cache -> Nominatim not called again
    resp2 = client.get("/api/geocode/reverse?lat=23.81034&lng=90.41254")
    assert resp2.status_code == 200
    assert resp2.get_json()["address_label"] == "Dhanmondi, Dhaka, Bangladesh"
    assert calls["count"] == 1

    # Upstream Nominatim failure on a new coordinate -> graceful fallback to null
    def failing_get(url: str, **kwargs: Any) -> Any:
        raise httpx.ConnectTimeout("timeout")

    monkeypatch.setattr("app.routes.geocode.httpx.get", failing_get)
    resp3 = client.get("/api/geocode/reverse?lat=24.0001&lng=90.0001")
    assert resp3.status_code == 200
    assert resp3.get_json()["address_label"] is None


def test_supabase_client_methods_raise_503_when_unconfigured() -> None:
    client = SupabaseClient(url="", service_role_key="")
    with pytest.raises(APIError) as exc_list:
        client.list_public_reports()
    assert exc_list.value.status_code == 503
    assert exc_list.value.code == "PERSISTENCE_UNAVAILABLE"

    with pytest.raises(APIError) as exc_nearby:
        client.get_nearby_reports(lat=23.81, lng=90.41)
    assert exc_nearby.value.status_code == 503
    assert exc_nearby.value.code == "PERSISTENCE_UNAVAILABLE"

    with pytest.raises(APIError) as exc_accept:
        client.accept_report(report_id="r1", volunteer_id="v1")
    assert exc_accept.value.status_code == 503
    assert exc_accept.value.code == "PERSISTENCE_UNAVAILABLE"


def test_search_geocode_mocked_and_cached(monkeypatch: pytest.MonkeyPatch) -> None:
    clear_geocode_cache()
    app = create_app({"TESTING": True})
    calls = {"count": 0}

    class StubResponse:
        def __init__(self, payload: list[dict[str, Any]]) -> None:
            self._payload = payload

        def raise_for_status(self) -> None:
            return None

        def json(self) -> list[dict[str, Any]]:
            return self._payload

    def fake_get(url: str, **kwargs: Any) -> Any:
        calls["count"] += 1
        return StubResponse(
            [
                {
                    "display_name": "Dhanmondi 27, Dhaka, Bangladesh",
                    "lat": "23.7510",
                    "lon": "90.3760",
                }
            ]
        )

    monkeypatch.setattr("app.routes.geocode.httpx.get", fake_get)
    client = app.test_client()

    bad = client.get("/api/geocode/search?q=a")
    assert bad.status_code == 400

    resp1 = client.get("/api/geocode/search?q=Dhanmondi%2027")
    assert resp1.status_code == 200
    items = resp1.get_json()["items"]
    assert len(items) == 1
    assert items[0]["display_name"] == "Dhanmondi 27, Dhaka, Bangladesh"
    assert items[0]["lat"] == pytest.approx(23.751)
    assert calls["count"] == 1

    # Second identical query (case-insensitive) hits cache
    resp2 = client.get("/api/geocode/search?q=dhanmondi%2027")
    assert resp2.status_code == 200
    assert calls["count"] == 1


def test_parse_exact_geo_point_supports_ewkb_hex_and_wkt() -> None:
    import struct

    from app.services.supabase_client import _parse_exact_geo_point

    ewkb = (
        bytes([1])
        + struct.pack("<II", 0x20000001, 4326)
        + struct.pack("<dd", 90.4125, 23.8103)
    ).hex()
    parsed = _parse_exact_geo_point(ewkb)
    assert parsed is not None
    assert parsed["lat"] == pytest.approx(23.8103)
    assert parsed["lng"] == pytest.approx(90.4125)

    wkt_parsed = _parse_exact_geo_point("SRID=4326;POINT(90.376 23.751)")
    assert wkt_parsed == {"lat": 23.751, "lng": 90.376}


def test_volunteer_availability_endpoint(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    class StubSupabase:
        def update_volunteer_availability(self, **kwargs: Any) -> dict[str, Any]:
            captured.update(kwargs)
            return {
                "id": kwargs["user_id"],
                "is_on_duty": kwargs["is_on_duty"],
                "last_lat": kwargs["lat"],
                "last_lng": kwargs["lng"],
            }

    monkeypatch.setattr("app.routes.volunteers.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # Citizen cannot toggle volunteer availability
    citizen_token = _make_token(sub="citizen-1", role="public_user")
    assert (
        client.patch(
            "/api/volunteers/availability",
            headers={"Authorization": f"Bearer {citizen_token}"},
            json={"is_on_duty": True},
        ).status_code
        == 403
    )

    vol_token = _make_token(sub="vol-1", role="volunteer")
    # Unpaired lat/lng -> 400
    assert (
        client.patch(
            "/api/volunteers/availability",
            headers={"Authorization": f"Bearer {vol_token}"},
            json={"is_on_duty": True, "lat": 23.81},
        ).status_code
        == 400
    )

    resp = client.patch(
        "/api/volunteers/availability",
        headers={"Authorization": f"Bearer {vol_token}"},
        json={"is_on_duty": True, "lat": 23.8103, "lng": 90.4125},
    )
    assert resp.status_code == 200
    assert resp.get_json()["profile"]["is_on_duty"] is True
    assert captured == {
        "user_id": "vol-1",
        "is_on_duty": True,
        "share_location": None,
        "lat": 23.8103,
        "lng": 90.4125,
    }


def test_admin_list_volunteers_and_verify_rpc(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class StubSupabase:
        def list_volunteers(self, *, status: str | None = None) -> list[dict[str, Any]]:
            assert status == "pending"
            return [
                {
                    "id": "vol-pending-1",
                    "role": "volunteer",
                    "full_name": "Rafiq Islam",
                    "area": "Mirpur",
                    "proof_note": "Rescued 5 dogs",
                    "is_verified": False,
                }
            ]

    monkeypatch.setattr("app.routes.volunteers.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # Non-admin -> 403
    vol_token = _make_token(sub="vol-1", role="volunteer")
    assert (
        client.get(
            "/api/admin/volunteers",
            headers={"Authorization": f"Bearer {vol_token}"},
        ).status_code
        == 403
    )

    # Admin -> 200
    admin_token = _make_token(sub="admin-1", role="admin")
    resp = client.get(
        "/api/admin/volunteers?status=pending",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert resp.status_code == 200
    items = resp.get_json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == "vol-pending-1"

    # Verify SupabaseClient.verify_volunteer calls admin_set_volunteer_verification RPC
    sb = SupabaseClient(url="https://example.supabase.co", service_role_key="service-key")
    captured_rpc: dict[str, Any] = {}

    def mock_post(url: str, **kwargs: Any) -> httpx.Response:
        captured_rpc["url"] = url
        captured_rpc["json"] = kwargs.get("json")
        return httpx.Response(
            200,
            json=[{"id": "vol-pending-1", "role": "volunteer", "is_verified": True}],
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx, "post", mock_post)
    result = sb.verify_volunteer(profile_id="vol-pending-1", is_verified=True)
    assert captured_rpc["url"].endswith("/rest/v1/rpc/admin_set_volunteer_verification")
    assert captured_rpc["json"] == {"p_profile_id": "vol-pending-1", "p_is_verified": True}
    assert result["is_verified"] is True
