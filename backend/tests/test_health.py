"""Tests for the /api/health endpoint and request-ID middleware."""

import uuid

from app import create_app


def test_health_returns_ok_and_request_id() -> None:
    app = create_app({"TESTING": True, "RATELIMIT_ENABLED": False, "GEMINI_API_KEY": ""})
    client = app.test_client()

    resp = client.get("/api/health")

    assert resp.status_code == 200
    assert "X-Request-ID" in resp.headers
    parsed_uuid = uuid.UUID(resp.headers["X-Request-ID"])
    data = resp.get_json()
    assert data["status"] == "ok"
    assert data["ai_provider"] == "gemini"
    assert data["ai_configured"] is False
    assert data["request_id"] == str(parsed_uuid)


def test_health_reports_ai_configured_when_gemini_key_present() -> None:
    app = create_app(
        {"TESTING": True, "RATELIMIT_ENABLED": False, "GEMINI_API_KEY": "test-key-present"}
    )
    client = app.test_client()

    resp = client.get("/api/health")

    assert resp.status_code == 200
    data = resp.get_json()
    assert data["ai_provider"] == "gemini"
    assert data["ai_configured"] is True


def test_health_echoes_incoming_request_id() -> None:
    app = create_app({"TESTING": True, "RATELIMIT_ENABLED": False})
    client = app.test_client()
    custom_id = str(uuid.uuid4())

    resp = client.get("/api/health", headers={"X-Request-ID": custom_id})

    assert resp.status_code == 200
    assert resp.headers["X-Request-ID"] == custom_id
    assert resp.get_json()["request_id"] == custom_id
