"""Tests for POST /api/triage and POST /api/reports endpoints."""

import io
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import jwt
import pytest
from flask import Flask

from app import create_app
from app.schemas.ai_brief import AIRescueBrief
from app.schemas.reports import CreateReportResponse
from app.services.supabase_client import SupabaseClient

TEST_JWT_SECRET = "test-super-secret-jwt-key-at-least-32-bytes"
VALID_JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"\x00" * 64


def _make_token(sub: str = "citizen-123") -> str:
    payload = {
        "sub": sub,
        "aud": "authenticated",
        "role": "authenticated",
        "exp": datetime.now(UTC) + timedelta(hours=1),
    }
    return jwt.encode(payload, TEST_JWT_SECRET, algorithm="HS256")


@pytest.fixture()
def app() -> Flask:
    return create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_JWT_AUDIENCE": "authenticated",
            "AI_ENABLED": False,
        }
    )


def test_triage_requires_auth(app: Flask) -> None:
    client = app.test_client()
    resp = client.post(
        "/api/triage",
        data={"image": (io.BytesIO(VALID_JPEG_BYTES), "dog.jpg")},
        content_type="multipart/form-data",
    )
    assert resp.status_code == 401
    assert resp.get_json()["error"]["code"] == "UNAUTHORIZED"


def test_triage_rejects_invalid_image_bytes(app: Flask) -> None:
    client = app.test_client()
    token = _make_token()
    resp = client.post(
        "/api/triage",
        headers={"Authorization": f"Bearer {token}"},
        data={"image": (io.BytesIO(b"not-a-valid-image"), "bad.txt")},
        content_type="multipart/form-data",
    )
    assert resp.status_code == 400
    assert resp.get_json()["error"]["code"] == "INVALID_IMAGE"


def test_triage_rejects_mime_type_mismatch(app: Flask) -> None:
    client = app.test_client()
    token = _make_token()

    resp_text = client.post(
        "/api/triage",
        headers={"Authorization": f"Bearer {token}"},
        data={"image": (io.BytesIO(VALID_JPEG_BYTES), "dog.txt", "text/plain")},
        content_type="multipart/form-data",
    )
    assert resp_text.status_code == 400
    assert resp_text.get_json()["error"]["code"] == "INVALID_IMAGE"

    resp_png = client.post(
        "/api/triage",
        headers={"Authorization": f"Bearer {token}"},
        data={"image": (io.BytesIO(VALID_JPEG_BYTES), "dog.png", "image/png")},
        content_type="multipart/form-data",
    )
    assert resp_png.status_code == 400
    assert resp_png.get_json()["error"]["code"] == "INVALID_IMAGE"


def test_triage_rejects_invalid_lat_lng_bounds(app: Flask) -> None:
    client = app.test_client()
    token = _make_token()

    resp_oob = client.post(
        "/api/triage",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "image": (io.BytesIO(VALID_JPEG_BYTES), "dog.jpg"),
            "lat": "95.0",
            "lng": "90.4125",
        },
        content_type="multipart/form-data",
    )
    assert resp_oob.status_code == 400
    assert resp_oob.get_json()["error"]["code"] == "VALIDATION_ERROR"

    resp_unpaired = client.post(
        "/api/triage",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "image": (io.BytesIO(VALID_JPEG_BYTES), "dog.jpg"),
            "lat": "23.8103",
        },
        content_type="multipart/form-data",
    )
    assert resp_unpaired.status_code == 400
    assert resp_unpaired.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_triage_returns_ai_suggestion_with_is_ai_suggestion_true(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class StubAI:
        def is_configured(self) -> bool:
            return True

        def analyze_image(
            self,
            image_bytes: bytes,
            *,
            species: str | None = None,
            condition: str | None = None,
            description: str | None = None,
        ) -> AIRescueBrief:
            assert image_bytes == VALID_JPEG_BYTES
            return AIRescueBrief(
                animal_detected=True,
                animal_count=1,
                species_visible="dog",
                condition_summary_en="Stray dog with visible leg injury.",
                condition_summary_bn="পায়ে আঘাতপ্রাপ্ত পথকুকুর।",
                visible_injuries=[],
                signs_of_distress=["Possible signs of limping"],
                mobility="can_move",
                likely_situation="Roadside injury",
                urgency=0.78,
                confidence=0.92,
                unclear_fields=[],
                suggested_equipment=[],
                species_mismatch=False,
                species_mismatch_warning=None,
                is_ai_suggestion=True,
                model_status="ok",
            )

    class StubSupabase:
        def find_duplicate_candidates_v2(self, **kwargs: Any) -> list[dict[str, Any]]:
            assert kwargs["lat"] == pytest.approx(23.8103)
            assert kwargs["lng"] == pytest.approx(90.4125)
            assert kwargs["species"] == "dog"
            assert kwargs["radius_meters"] == pytest.approx(150.0)
            assert kwargs["window_hours"] == 6
            return [
                {
                    "report_id": "11111111-1111-1111-1111-111111111111",
                    "similarity": None,
                    "distance_m": 42.5,
                }
            ]

    monkeypatch.setattr("app.routes.triage.get_ai_triage_service", lambda: StubAI())
    monkeypatch.setattr("app.routes.triage.get_supabase_client", lambda: StubSupabase())

    client = app.test_client()
    token = _make_token()
    resp = client.post(
        "/api/triage",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "image": (io.BytesIO(VALID_JPEG_BYTES), "dog.jpg"),
            "lat": "23.8103",
            "lng": "90.4125",
        },
        content_type="multipart/form-data",
    )

    assert resp.status_code == 200
    data = resp.get_json()
    parsed = AIRescueBrief.model_validate(data)
    assert parsed.is_ai_suggestion is True
    assert parsed.model_status == "ok"
    assert parsed.species_visible == "dog"
    assert len(data["duplicate_candidates"]) == 1
    assert data["duplicate_candidates"][0]["report_id"] == "11111111-1111-1111-1111-111111111111"


def test_create_report_requires_auth(app: Flask) -> None:
    client = app.test_client()
    resp = client.post(
        "/api/reports",
        json={"condition": "injured", "location": {"lat": 23.8103, "lng": 90.4125}},
    )
    assert resp.status_code == 401
    assert resp.get_json()["error"]["code"] == "UNAUTHORIZED"


def test_create_report_validates_payload(app: Flask) -> None:
    client = app.test_client()
    token = _make_token()
    resp = client.post(
        "/api/reports",
        headers={"Authorization": f"Bearer {token}"},
        json={"condition": "unknown_status", "location": {"lat": 200.0, "lng": 90.4125}},
    )
    assert resp.status_code == 400
    assert resp.get_json()["error"]["code"] == "VALIDATION_ERROR"


def test_create_report_succeeds_with_coarse_location_and_degraded_ai(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    class StubSupabase:
        def download_storage_object(self, storage_path: str) -> bytes | None:
            return None

        def find_duplicate_candidates_v2(self, **kwargs: Any) -> list[dict[str, Any]]:
            captured["dup_v2"] = kwargs
            return []

        def create_report_atomic(self, **kwargs: Any) -> dict[str, Any]:
            captured["create_report_atomic"] = kwargs
            return {
                "id": "22222222-2222-2222-2222-222222222222",
                "reporter_id": kwargs["reporter_id"],
                "description": kwargs["description"],
                "species": kwargs["species"],
                "condition": kwargs["condition"],
                "severity": kwargs["severity"],
                "ai_confidence": kwargs["ai_confidence"],
                "is_ai_suggestion": True,
                "ai_rescue_brief": kwargs["ai_rescue_brief"],
                "coarse_location": {"lat": 23.812, "lng": 90.412},
                "address_label": kwargs["address_label"],
                "status": "Pending",
                "created_at": "2026-12-05T18:00:00+00:00",
            }

        def insert_duplicate_links(self, **kwargs: Any) -> list[dict[str, Any]]:
            return []

        def escalate_unaccepted_reports(self, **kwargs: Any) -> list[dict[str, Any]]:
            captured["escalate"] = kwargs
            return []

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())

    client = app.test_client()
    token = _make_token(sub="verified-jwt-user-42")
    exact_lat, exact_lng = 23.810345, 90.412567

    resp = client.post(
        "/api/reports",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "species": "dog",
            "description": "Limping dog near Dhanmondi",
            "condition": "injured",
            "location": {"lat": exact_lat, "lng": exact_lng},
            "address_label": "Dhanmondi, Dhaka",
            "storage_path": "verified-jwt-user-42/dog-1.jpg",
            "reporter_id": "spoofed-user-id",
        },
    )

    assert resp.status_code == 201
    parsed = CreateReportResponse.model_validate(resp.get_json())
    assert parsed.report.id == "22222222-2222-2222-2222-222222222222"
    assert parsed.report.status.value == "Pending"
    assert parsed.report.is_ai_suggestion is True
    assert parsed.report.species == "dog"
    assert parsed.report.coarse_location.lat != exact_lat
    assert parsed.report.coarse_location.lng != exact_lng
    assert parsed.report.image_urls == ["verified-jwt-user-42/dog-1.jpg"]
    assert parsed.ai_rescue_brief.is_ai_suggestion is True
    assert parsed.ai_rescue_brief.model_status == "ai_unavailable_manual_triage"

    # Must use verified JWT user ID, never spoofed body field
    assert captured["create_report_atomic"]["reporter_id"] == "verified-jwt-user-42"
    assert captured["create_report_atomic"]["storage_path"] == "verified-jwt-user-42/dog-1.jpg"
    assert captured["create_report_atomic"]["species"] == "dog"
    assert captured["dup_v2"]["radius_meters"] == pytest.approx(150.0)
    assert captured["dup_v2"]["window_hours"] == 6
    assert captured["dup_v2"]["species"] == "dog"


def test_create_report_returns_503_when_persistence_unconfigured(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    unconfigured = SupabaseClient(url="", service_role_key="")
    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: unconfigured)

    client = app.test_client()
    token = _make_token(sub="citizen-123")
    resp = client.post(
        "/api/reports",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "condition": "injured",
            "location": {"lat": 23.8103, "lng": 90.4125},
            "run_ai_triage": False,
        },
    )

    assert resp.status_code == 503
    assert resp.get_json()["error"]["code"] == "PERSISTENCE_UNAVAILABLE"


def test_create_report_rejects_foreign_storage_path_with_403(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    called = False

    class StubSupabase:
        def download_storage_object(self, storage_path: str) -> bytes | None:
            nonlocal called
            called = True
            return None

        def create_report_atomic(self, **kwargs: Any) -> dict[str, Any]:
            nonlocal called
            called = True
            return {}

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())

    client = app.test_client()
    token = _make_token(sub="citizen-123")

    for bad_path in [
        "other-user/dog.jpg",
        "/citizen-123/dog.jpg",
        "citizen-123/../other-user/dog.jpg",
    ]:
        resp = client.post(
            "/api/reports",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "condition": "injured",
                "location": {"lat": 23.8103, "lng": 90.4125},
                "storage_path": bad_path,
            },
        )
        assert resp.status_code == 403
        assert resp.get_json()["error"]["code"] == "FORBIDDEN"

    assert called is False


def test_duplicate_detection_v2_calls_rpc_with_150m_6h_same_species(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sb = SupabaseClient(url="https://example.supabase.co", service_role_key="service-key")
    captured: dict[str, Any] = {}

    def mock_post(url: str, **kwargs: Any) -> httpx.Response:
        captured["url"] = url
        captured["json"] = kwargs.get("json")
        return httpx.Response(
            200,
            json=[{"report_id": "rep-existing-1", "distance_m": 85.2}],
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx, "post", mock_post)

    candidates = sb.find_duplicate_candidates_v2(
        lat=23.8103,
        lng=90.4125,
        species="Dog",
        radius_meters=150.0,
        window_hours=6,
    )

    assert captured["url"].endswith("/rest/v1/rpc/find_duplicate_candidates_v2")
    assert captured["json"] == {
        "query_lat": 23.8103,
        "query_lng": 90.4125,
        "query_species": "dog",
        "radius_meters": 150.0,
        "window_hours": 6,
    }
    assert candidates == [{"report_id": "rep-existing-1", "similarity": None, "distance_m": 85.2}]


def test_my_reports_and_my_cases_endpoints(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class StubSupabase:
        def list_my_reports(
            self, *, reporter_id: str, page: int = 1, per_page: int = 20
        ) -> tuple[list[dict[str, Any]], int]:
            assert reporter_id == "citizen-1"
            return (
                [
                    {
                        "id": "rep-mine-1",
                        "description": "Stray puppy",
                        "species": "dog",
                        "condition": "injured",
                        "severity": 0.7,
                        "ai_confidence": 0.85,
                        "is_ai_suggestion": True,
                        "ai_rescue_brief": {"model_status": "ok"},
                        "coarse_location": {"lat": 23.812, "lng": 90.412},
                        "address_label": "Dhanmondi",
                        "status": "Pending",
                        "image_urls": [],
                        "escalated_at": None,
                        "alert_radius_km": 5.0,
                        "created_at": "2026-12-06T10:00:00Z",
                    }
                ],
                1,
            )

        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

        def list_my_cases(
            self, *, volunteer_id: str, page: int = 1, per_page: int = 20
        ) -> tuple[list[dict[str, Any]], int]:
            assert volunteer_id == "vol-verified"
            return (
                [
                    {
                        "id": "case-1",
                        "description": "Injured cat",
                        "species": "cat",
                        "condition": "injured",
                        "severity": 0.8,
                        "ai_confidence": 0.9,
                        "is_ai_suggestion": True,
                        "ai_rescue_brief": {"model_status": "ok"},
                        "coarse_location": {"lat": 23.812, "lng": 90.412},
                        "exact_location": {"lat": 23.8103, "lng": 90.4125},
                        "address_label": "Banani",
                        "status": "Accepted",
                        "image_urls": [],
                        "escalated_at": None,
                        "alert_radius_km": 5.0,
                        "created_at": "2026-12-06T09:00:00Z",
                    }
                ],
                1,
            )

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())
    client = app.test_client()

    # Unauthenticated -> 401
    assert client.get("/api/my-reports").status_code == 401
    assert client.get("/api/my-cases").status_code == 401

    citizen_token = _make_token(sub="citizen-1")
    resp_reports = client.get(
        "/api/my-reports",
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert resp_reports.status_code == 200
    assert len(resp_reports.get_json()["items"]) == 1
    assert resp_reports.get_json()["items"][0]["id"] == "rep-mine-1"

    # Citizen cannot access /api/my-cases -> 403
    resp_forbidden = client.get(
        "/api/my-cases",
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert resp_forbidden.status_code == 403

    vol_token = jwt.encode(
        {
            "sub": "vol-verified",
            "aud": "authenticated",
            "role": "authenticated",
            "app_metadata": {"role": "volunteer"},
            "exp": datetime.now(UTC) + timedelta(hours=1),
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )
    resp_cases = client.get(
        "/api/my-cases",
        headers={"Authorization": f"Bearer {vol_token}"},
    )
    assert resp_cases.status_code == 200
    items = resp_cases.get_json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == "case-1"
    assert items[0]["exact_location"] == {"lat": 23.8103, "lng": 90.4125}
