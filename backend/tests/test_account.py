"""Tests for account deletion endpoint."""

from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock

import jwt
import pytest
from flask import Flask

from app import create_app
from app.errors import APIError

TEST_JWT_SECRET = "test-super-secret-jwt-key-at-least-32-bytes"


@pytest.fixture()
def app_client() -> Flask:
    return create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_JWT_AUDIENCE": "authenticated",
        }
    )


def _make_token(sub: str = "user-123") -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": sub,
        "aud": "authenticated",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=30)).timestamp()),
        "app_metadata": {"role": "public_user"},
    }
    return jwt.encode(payload, TEST_JWT_SECRET, algorithm="HS256")


def test_delete_account_requires_auth(app_client: Flask) -> None:
    client = app_client.test_client()
    resp = client.delete("/api/account")
    assert resp.status_code == 401


def test_delete_account_success(
    app_client: Flask, monkeypatch: pytest.MonkeyPatch
) -> None:
    mock_sb = MagicMock()
    monkeypatch.setattr("app.routes.account.get_supabase_client", lambda: mock_sb)

    client = app_client.test_client()
    token = _make_token("user-abc")
    resp = client.delete(
        "/api/account",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    assert resp.get_json() == {"deleted": True}
    mock_sb.delete_user_account.assert_called_once_with("user-abc")


def test_delete_account_propagates_database_error(
    app_client: Flask, monkeypatch: pytest.MonkeyPatch
) -> None:
    mock_sb = MagicMock()
    mock_sb.delete_user_account.side_effect = APIError(
        "DATABASE_ERROR", "Failed to delete user account", 502
    )
    monkeypatch.setattr("app.routes.account.get_supabase_client", lambda: mock_sb)

    client = app_client.test_client()
    token = _make_token("user-abc")
    resp = client.delete(
        "/api/account",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 502
    assert resp.get_json()["error"]["code"] == "DATABASE_ERROR"
