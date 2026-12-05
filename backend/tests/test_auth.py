"""Tests for Supabase JWT authentication and role-based access control."""

from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import pytest
from flask import Flask, g, jsonify

from app import create_app
from app.auth import require_auth, require_role
from app.schemas.common import ErrorResponse

TEST_JWT_SECRET = "test-super-secret-jwt-key-at-least-32-bytes"


@pytest.fixture()
def auth_app() -> Flask:
    app = create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_JWT_AUDIENCE": "authenticated",
        }
    )

    @app.get("/api/test-protected")
    @require_auth
    def protected_route() -> tuple[Any, int]:
        return jsonify({"user_id": g.current_user.id, "role": g.current_user.role}), 200

    @app.get("/api/test-volunteer")
    @require_role("volunteer", "organization", "admin")
    def volunteer_route() -> tuple[Any, int]:
        return jsonify({"user_id": g.current_user.id, "role": g.current_user.role}), 200

    return app


def _make_token(
    *,
    sub: str = "user-123",
    role: str | None = None,
    app_metadata: dict[str, Any] | None = None,
    user_metadata: dict[str, Any] | None = None,
    exp_delta: timedelta = timedelta(hours=1),
    secret: str = TEST_JWT_SECRET,
) -> str:
    payload: dict[str, Any] = {
        "sub": sub,
        "aud": "authenticated",
        "exp": datetime.now(UTC) + exp_delta,
    }
    if role is not None:
        payload["role"] = role
    if app_metadata is not None:
        payload["app_metadata"] = app_metadata
    if user_metadata is not None:
        payload["user_metadata"] = user_metadata
    return jwt.encode(payload, secret, algorithm="HS256")


def _assert_error_response(resp: Any, expected_status: int, expected_code: str) -> None:
    assert resp.status_code == expected_status
    data = resp.get_json()
    parsed = ErrorResponse.model_validate(data)
    assert parsed.error.code == expected_code
    assert parsed.error.message
    assert parsed.request_id == resp.headers.get("X-Request-ID")


def test_require_auth_rejects_missing_header(auth_app: Flask) -> None:
    client = auth_app.test_client()
    resp = client.get("/api/test-protected")
    _assert_error_response(resp, 401, "UNAUTHORIZED")


def test_require_auth_rejects_malformed_header(auth_app: Flask) -> None:
    client = auth_app.test_client()
    resp = client.get("/api/test-protected", headers={"Authorization": "Basic abc123"})
    _assert_error_response(resp, 401, "UNAUTHORIZED")


def test_require_auth_rejects_invalid_signature(auth_app: Flask) -> None:
    client = auth_app.test_client()
    bad_token = _make_token(secret="wrong-secret-key-that-does-not-match-32b")
    resp = client.get("/api/test-protected", headers={"Authorization": f"Bearer {bad_token}"})
    _assert_error_response(resp, 401, "UNAUTHORIZED")


def test_require_auth_rejects_expired_token(auth_app: Flask) -> None:
    client = auth_app.test_client()
    expired_token = _make_token(exp_delta=timedelta(minutes=-5))
    resp = client.get("/api/test-protected", headers={"Authorization": f"Bearer {expired_token}"})
    _assert_error_response(resp, 401, "UNAUTHORIZED")


def test_require_auth_accepts_valid_token(auth_app: Flask) -> None:
    client = auth_app.test_client()
    token = _make_token(sub="citizen-42", role="authenticated")
    resp = client.get("/api/test-protected", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    assert resp.get_json() == {"user_id": "citizen-42", "role": "public_user"}


def test_require_role_rejects_insufficient_role_and_ignores_user_metadata(auth_app: Flask) -> None:
    client = auth_app.test_client()
    # Attempt to spoof admin role via user_metadata must be ignored
    token = _make_token(
        sub="citizen-99",
        role="authenticated",
        user_metadata={"role": "admin"},
    )
    resp = client.get("/api/test-volunteer", headers={"Authorization": f"Bearer {token}"})
    _assert_error_response(resp, 403, "FORBIDDEN")


def test_require_role_allows_verified_app_metadata_role(auth_app: Flask) -> None:
    client = auth_app.test_client()
    token = _make_token(
        sub="vol-7",
        role="authenticated",
        app_metadata={"role": "volunteer"},
    )
    resp = client.get("/api/test-volunteer", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    assert resp.get_json() == {"user_id": "vol-7", "role": "volunteer"}


def test_require_role_rejects_missing_token_with_401(auth_app: Flask) -> None:
    client = auth_app.test_client()
    resp = client.get("/api/test-volunteer")
    _assert_error_response(resp, 401, "UNAUTHORIZED")
