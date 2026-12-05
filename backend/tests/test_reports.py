"""Tests for POST /api/triage and POST /api/reports endpoints."""

import io
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import pytest
from flask import Flask

from app import create_app
from app.schemas.reports import AITriageSuggestion, CreateReportResponse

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


def test_triage_returns_ai_suggestion_with_is_ai_suggestion_true(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class StubAI:
        def is_loaded(self) -> bool:
            return True

        def analyze_image(self, image_bytes: bytes) -> dict[str, Any]:
            assert image_bytes == VALID_JPEG_BYTES
            return {
                "is_ai_suggestion": True,
                "model_status": "ok",
                "animal_detected": True,
                "species": "dog",
                "species_confidence": 0.92,
                "condition": "injured",
                "condition_confidence": 0.87,
                "severity": 0.78,
                "embedding": [0.1] * 512,
            }

    class StubSupabase:
        def find_duplicate_candidates(self, **kwargs: Any) -> list[dict[str, Any]]:
            assert kwargs["lat"] == pytest.approx(23.8103)
            assert kwargs["lng"] == pytest.approx(90.4125)
            return [
                {
                    "report_id": "11111111-1111-1111-1111-111111111111",
                    "similarity": 0.91,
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
    parsed = AITriageSuggestion.model_validate(resp.get_json())
    assert parsed.is_ai_suggestion is True
    assert parsed.model_status == "ok"
    assert parsed.species == "dog"
    assert len(parsed.duplicate_candidates) == 1
    assert parsed.duplicate_candidates[0].report_id == "11111111-1111-1111-1111-111111111111"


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

        def find_duplicate_candidates(self, **kwargs: Any) -> list[dict[str, Any]]:
            return []

        def create_report(self, **kwargs: Any) -> dict[str, Any]:
            captured["create_report"] = kwargs
            return {
                "id": "22222222-2222-2222-2222-222222222222",
                "reporter_id": kwargs["reporter_id"],
                "description": kwargs["description"],
                "species": kwargs["species"],
                "condition": kwargs["condition"],
                "severity": kwargs["severity"],
                "ai_confidence": kwargs["ai_confidence"],
                "is_ai_suggestion": True,
                "coarse_location": {"lat": 23.812, "lng": 90.412},
                "address_label": kwargs["address_label"],
                "status": "Pending",
                "created_at": "2026-12-05T18:00:00+00:00",
            }

        def insert_report_image(self, **kwargs: Any) -> dict[str, Any] | None:
            captured["insert_report_image"] = kwargs
            return None

        def insert_status_history(self, **kwargs: Any) -> dict[str, Any] | None:
            captured["insert_status_history"] = kwargs
            return None

        def insert_duplicate_links(self, **kwargs: Any) -> list[dict[str, Any]]:
            return []

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: StubSupabase())

    client = app.test_client()
    token = _make_token(sub="verified-jwt-user-42")
    exact_lat, exact_lng = 23.810345, 90.412567

    resp = client.post(
        "/api/reports",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "description": "Limping dog near Dhanmondi",
            "condition": "injured",
            "location": {"lat": exact_lat, "lng": exact_lng},
            "address_label": "Dhanmondi, Dhaka",
            "storage_path": "reports/dog-1.jpg",
            "reporter_id": "spoofed-user-id",
        },
    )

    assert resp.status_code == 201
    parsed = CreateReportResponse.model_validate(resp.get_json())
    assert parsed.report.id == "22222222-2222-2222-2222-222222222222"
    assert parsed.report.status.value == "Pending"
    assert parsed.report.is_ai_suggestion is True
    assert parsed.report.coarse_location.lat != exact_lat
    assert parsed.report.coarse_location.lng != exact_lng
    assert parsed.ai_triage.is_ai_suggestion is True
    assert parsed.ai_triage.model_status == "degraded_manual_triage"

    # Must use verified JWT user ID, never spoofed body field
    assert captured["create_report"]["reporter_id"] == "verified-jwt-user-42"
    assert captured["insert_status_history"]["new_status"] == "Pending"
    assert captured["insert_status_history"]["changed_by"] == "verified-jwt-user-42"
    assert captured["insert_report_image"]["storage_path"] == "reports/dog-1.jpg"
