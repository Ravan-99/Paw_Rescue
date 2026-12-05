"""Tests for Phase 5 HITL status updates, AI feedback overrides, and duplicate confirmation."""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import jwt
import pytest
from flask import Flask

from app import create_app
from app.errors import APIError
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
    return create_app(
        {
            "TESTING": True,
            "RATELIMIT_ENABLED": False,
            "SUPABASE_JWT_SECRET": TEST_JWT_SECRET,
            "SUPABASE_JWT_AUDIENCE": "authenticated",
            "AI_ENABLED": False,
        }
    )


def test_patch_report_status_rejects_unverified_and_handles_valid_and_conflict(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = app.test_client()

    # 1. public_user -> 403 from @require_role
    public_token = _make_token(sub="citizen-1", role="public_user")
    resp_public = client.patch(
        "/api/reports/rep-1/status",
        headers={"Authorization": f"Bearer {public_token}"},
        json={"status": "In Progress"},
    )
    assert resp_public.status_code == 403
    assert resp_public.get_json()["error"]["code"] == "FORBIDDEN"

    # 2. volunteer with is_verified=False -> 403
    class UnverifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return False

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: UnverifiedSupabase())
    unverified_token = _make_token(sub="vol-unverified", role="volunteer")
    resp_unverified = client.patch(
        "/api/reports/rep-1/status",
        headers={"Authorization": f"Bearer {unverified_token}"},
        json={"status": "In Progress"},
    )
    assert resp_unverified.status_code == 403
    assert resp_unverified.get_json()["error"]["code"] == "FORBIDDEN"

    # 3. verified volunteer -> 200 valid transition, then 409 invalid transition
    class VerifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

        def update_report_status(
            self,
            report_id: str,
            new_status: str,
            changed_by: str,
            note: str | None = None,
        ) -> dict[str, Any]:
            if report_id == "rep-terminal":
                raise APIError(
                    "INVALID_STATUS_TRANSITION",
                    "Report status cannot transition from a terminal state",
                    409,
                )
            assert report_id == "rep-1"
            assert new_status == "In Progress"
            assert changed_by == "vol-verified"
            assert note == "On the way to location"
            return {
                "id": report_id,
                "old_status": "Accepted",
                "new_status": new_status,
            }

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: VerifiedSupabase())
    verified_token = _make_token(sub="vol-verified", role="volunteer")

    resp_ok = client.patch(
        "/api/reports/rep-1/status",
        headers={"Authorization": f"Bearer {verified_token}"},
        json={"status": "In Progress", "note": "On the way to location"},
    )
    assert resp_ok.status_code == 200
    ok_data = resp_ok.get_json()
    assert ok_data["id"] == "rep-1"
    assert ok_data["old_status"] == "Accepted"
    assert ok_data["status"] == "In Progress"
    assert ok_data["request_id"]

    resp_conflict = client.patch(
        "/api/reports/rep-terminal/status",
        headers={"Authorization": f"Bearer {verified_token}"},
        json={"status": "Accepted"},
    )
    assert resp_conflict.status_code == 409
    assert resp_conflict.get_json()["error"]["code"] == "INVALID_STATUS_TRANSITION"


def test_post_ai_feedback_rejects_unverified_invalid_field_and_accepts_valid(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = app.test_client()

    # 1. unverified volunteer -> 403
    class UnverifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return False

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: UnverifiedSupabase())
    unverified_token = _make_token(sub="vol-unverified", role="volunteer")
    resp_unverified = client.post(
        "/api/reports/rep-1/ai-feedback",
        headers={"Authorization": f"Bearer {unverified_token}"},
        json={"field": "species", "ai_value": "dog", "human_value": "cat"},
    )
    assert resp_unverified.status_code == 403
    assert resp_unverified.get_json()["error"]["code"] == "FORBIDDEN"

    # 2. verified volunteer -> 400 invalid field, 201 valid override
    captured: dict[str, Any] = {}

    class VerifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

        def insert_ai_feedback(
            self,
            report_id: str,
            field: str,
            ai_value: str,
            human_value: str,
            volunteer_id: str,
        ) -> dict[str, Any]:
            captured.update(
                {
                    "report_id": report_id,
                    "field": field,
                    "ai_value": ai_value,
                    "human_value": human_value,
                    "volunteer_id": volunteer_id,
                }
            )
            return {
                "id": "fb-1",
                "report_id": report_id,
                "field": field,
                "ai_value": ai_value,
                "human_value": human_value,
                "volunteer_id": volunteer_id,
            }

    monkeypatch.setattr("app.routes.reports.get_supabase_client", lambda: VerifiedSupabase())
    verified_token = _make_token(sub="vol-verified", role="volunteer")

    resp_invalid = client.post(
        "/api/reports/rep-1/ai-feedback",
        headers={"Authorization": f"Bearer {verified_token}"},
        json={"field": "invalid_field", "ai_value": "foo", "human_value": "bar"},
    )
    assert resp_invalid.status_code == 400
    assert resp_invalid.get_json()["error"]["code"] == "VALIDATION_ERROR"

    resp_created = client.post(
        "/api/reports/rep-1/ai-feedback",
        headers={"Authorization": f"Bearer {verified_token}"},
        json={"field": "severity", "ai_value": "0.4", "human_value": "0.85"},
    )
    assert resp_created.status_code == 201
    created_data = resp_created.get_json()
    assert created_data["feedback"]["id"] == "fb-1"
    assert created_data["feedback"]["field"] == "severity"
    assert created_data["request_id"]
    assert captured == {
        "report_id": "rep-1",
        "field": "severity",
        "ai_value": "0.4",
        "human_value": "0.85",
        "volunteer_id": "vol-verified",
    }


def test_post_duplicate_confirm_rejects_unverified_and_handles_merge_unmerge(
    app: Flask,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = app.test_client()

    # 1. unverified volunteer -> 403
    class UnverifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return False

    monkeypatch.setattr("app.routes.duplicates.get_supabase_client", lambda: UnverifiedSupabase())
    unverified_token = _make_token(sub="vol-unverified", role="volunteer")
    resp_unverified = client.post(
        "/api/duplicates/rep-2/confirm",
        headers={"Authorization": f"Bearer {unverified_token}"},
        json={"duplicate_of": "rep-1", "action": "merge"},
    )
    assert resp_unverified.status_code == 403
    assert resp_unverified.get_json()["error"]["code"] == "FORBIDDEN"

    # 2. verified volunteer -> 200 merge & unmerge
    class VerifiedSupabase:
        def is_user_verified_rescuer(self, user_id: str) -> bool:
            return user_id == "vol-verified"

        def confirm_duplicate(
            self,
            report_id: str,
            duplicate_of: str,
            action: str,
            volunteer_id: str,
        ) -> dict[str, Any]:
            assert report_id == "rep-2"
            assert duplicate_of == "rep-1"
            assert volunteer_id == "vol-verified"
            return {
                "report_id": report_id,
                "duplicate_of": duplicate_of,
                "action": action,
                "link_status": "confirmed" if action == "merge" else "rejected",
            }

    monkeypatch.setattr("app.routes.duplicates.get_supabase_client", lambda: VerifiedSupabase())
    verified_token = _make_token(sub="vol-verified", role="volunteer")

    resp_merge = client.post(
        "/api/duplicates/rep-2/confirm",
        headers={"Authorization": f"Bearer {verified_token}"},
        json={"duplicate_of": "rep-1", "action": "merge"},
    )
    assert resp_merge.status_code == 200
    merge_data = resp_merge.get_json()
    assert merge_data["action"] == "merge"
    assert merge_data["link_status"] == "confirmed"
    assert merge_data["request_id"]

    resp_unmerge = client.post(
        "/api/duplicates/rep-2/confirm",
        headers={"Authorization": f"Bearer {verified_token}"},
        json={"duplicate_of": "rep-1", "action": "unmerge"},
    )
    assert resp_unmerge.status_code == 200
    unmerge_data = resp_unmerge.get_json()
    assert unmerge_data["action"] == "unmerge"
    assert unmerge_data["link_status"] == "rejected"
    assert unmerge_data["request_id"]


def test_supabase_client_phase5_methods_map_errors_and_update_severity_float(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sb = SupabaseClient(url="https://example.supabase.co", service_role_key="service-key")

    # 1. update_report_status maps REPORT_NOT_FOUND -> 404 and INVALID_STATUS_TRANSITION -> 409
    def mock_post_not_found(*args: Any, **kwargs: Any) -> httpx.Response:
        return httpx.Response(
            400,
            json={"message": "REPORT_NOT_FOUND"},
            request=httpx.Request("POST", args[0]),
        )

    monkeypatch.setattr(httpx, "post", mock_post_not_found)
    with pytest.raises(APIError) as exc_404:
        sb.update_report_status("rep-missing", "Accepted", "vol-1", None)
    assert exc_404.value.status_code == 404

    def mock_post_conflict(*args: Any, **kwargs: Any) -> httpx.Response:
        return httpx.Response(
            400,
            json={"message": "INVALID_STATUS_TRANSITION"},
            request=httpx.Request("POST", args[0]),
        )

    monkeypatch.setattr(httpx, "post", mock_post_conflict)
    with pytest.raises(APIError) as exc_409:
        sb.update_report_status("rep-done", "Accepted", "vol-1", None)
    assert exc_409.value.status_code == 409

    # 2. insert_ai_feedback converts severity to float when patching reports
    captured_patch: dict[str, Any] = {}
    captured_fb: dict[str, Any] = {}

    def mock_patch(url: str, **kwargs: Any) -> httpx.Response:
        captured_patch["json"] = kwargs.get("json")
        return httpx.Response(
            200,
            json=[{"id": "rep-1", "severity": 0.9}],
            request=httpx.Request("PATCH", url),
        )

    def mock_post_fb(url: str, **kwargs: Any) -> httpx.Response:
        captured_fb["json"] = kwargs.get("json")
        return httpx.Response(
            201,
            json=[{"id": "fb-1", **kwargs["json"]}],
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx, "patch", mock_patch)
    monkeypatch.setattr(httpx, "post", mock_post_fb)

    fb = sb.insert_ai_feedback("rep-1", "severity", "0.5", "0.9", "vol-1")
    assert fb["id"] == "fb-1"
    assert isinstance(captured_patch["json"]["severity"], float)
    assert captured_patch["json"]["severity"] == pytest.approx(0.9)
    assert captured_fb["json"]["human_value"] == "0.9"

    # 3. confirm_duplicate maps REPORT_NOT_FOUND -> 404
    monkeypatch.setattr(httpx, "post", mock_post_not_found)
    with pytest.raises(APIError) as dup_404:
        sb.confirm_duplicate("rep-missing", "rep-1", "merge", "vol-1")
    assert dup_404.value.status_code == 404
