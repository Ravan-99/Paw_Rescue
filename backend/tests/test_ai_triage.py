"""Unit tests for image validation, priority scoring, and mocked Gemini AI triage service."""

import io
import json
import math
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from google.genai import errors as genai_errors
from PIL import Image

from app.errors import APIError
from app.schemas.ai_brief import EQUIPMENT_VOCABULARY, AIRescueBrief
from app.services.ai_triage import AITriageService, get_ai_triage_service
from app.services.image_validation import MAX_IMAGE_BYTES, validate_image_bytes
from app.services.priority import calculate_priority_score


def _make_real_jpeg_bytes(width: int = 1200, height: int = 900) -> bytes:
    """Create valid JPEG bytes using Pillow for compression tests."""
    img = Image.new("RGB", (width, height), color=(180, 120, 90))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def _valid_brief_payload(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "animal_detected": True,
        "animal_count": 1,
        "species_visible": "dog",
        "condition_summary_en": "A stray dog appears to be limping on its front left leg.",
        "condition_summary_bn": "একটি পথকুকুরের সামনের বাম পায়ে খুঁড়িয়ে হাঁটার লক্ষণ দেখা যাচ্ছে।",
        "visible_injuries": [
            {"body_part": "front left leg", "description": "visible swelling near paw"}
        ],
        "signs_of_distress": ["Possible signs of limping and guarding front limb"],
        "mobility": "can_move",
        "likely_situation": "Possible minor roadside injury or sprain",
        "urgency": 0.72,
        "confidence": 0.88,
        "unclear_fields": [],
        "suggested_equipment": [
            {
                "item": "leash/muzzle",
                "reason": "Safe restraint if frightened",
                "label": "suggestion",
            },
            {
                "item": "blanket/towel",
                "reason": "Gentle wrapping for transport",
                "label": "suggestion",
            },
        ],
        "species_mismatch": False,
        "species_mismatch_warning": None,
    }
    base.update(overrides)
    return base


# ---------------------------------------------------------------------------
# Image validation tests
# ---------------------------------------------------------------------------


def test_validate_image_bytes_accepts_valid_magic_headers() -> None:
    assert validate_image_bytes(b"\xff\xd8\xff\xe0\x00\x10JFIF") == "jpeg"
    assert validate_image_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") == "png"
    assert validate_image_bytes(b"RIFF\x24\x00\x00\x00WEBPVP8 ") == "webp"


def test_validate_image_bytes_accepts_exact_max_size() -> None:
    payload = b"\xff\xd8\xff" + b"\x00" * (MAX_IMAGE_BYTES - 3)
    assert len(payload) == MAX_IMAGE_BYTES
    assert validate_image_bytes(payload) == "jpeg"


def test_validate_image_bytes_rejects_fake_jpeg_with_400() -> None:
    with pytest.raises(APIError) as exc_info:
        validate_image_bytes(b"this is plain text pretending to be a jpg")

    assert exc_info.value.status_code == 400
    assert exc_info.value.code == "INVALID_IMAGE"


def test_validate_image_bytes_rejects_empty_bytes_with_400() -> None:
    with pytest.raises(APIError) as exc_info:
        validate_image_bytes(b"")

    assert exc_info.value.status_code == 400
    assert exc_info.value.code == "INVALID_IMAGE"


def test_validate_image_bytes_rejects_oversized_payload_with_413() -> None:
    oversized = b"\xff\xd8\xff" + b"\x00" * (MAX_IMAGE_BYTES - 2)
    assert len(oversized) == MAX_IMAGE_BYTES + 1

    with pytest.raises(APIError) as exc_info:
        validate_image_bytes(oversized)

    assert exc_info.value.status_code == 413
    assert exc_info.value.code == "INVALID_IMAGE"


# ---------------------------------------------------------------------------
# Priority scoring tests
# ---------------------------------------------------------------------------


def test_calculate_priority_score_matches_formula() -> None:
    score = calculate_priority_score(
        severity=0.8,
        waiting_hours=3.0,
        distance_km=2.0,
        alpha=5.0,
        beta=1.5,
        gamma=2.0,
        tau_km=4.0,
    )
    expected = 5.0 * 0.8 + 1.5 * math.log1p(3.0) + 2.0 * math.exp(-2.0 / 4.0)
    assert math.isclose(score, expected, rel_tol=1e-9)


def test_calculate_priority_score_clamps_negative_and_zero_tau_edge_cases() -> None:
    score = calculate_priority_score(
        severity=0.5,
        waiting_hours=-10.0,
        distance_km=-5.0,
        alpha=4.0,
        beta=2.0,
        gamma=3.0,
        tau_km=0.0,
    )
    expected = 4.0 * 0.5 + 2.0 * math.log1p(0.0) + 3.0 * math.exp(0.0)
    assert math.isclose(score, expected, rel_tol=1e-9)


# ---------------------------------------------------------------------------
# Mocked Gemini AI Triage Service tests (never call real Gemini API)
# ---------------------------------------------------------------------------


def test_ai_triage_missing_api_key_returns_manual_fallback() -> None:
    service = AITriageService(api_key="")
    assert service.is_configured() is False
    assert get_ai_triage_service().is_configured() is False

    brief = service.analyze_image(
        b"\xff\xd8\xff\xe0dummy",
        species="dog",
        condition="injured",
        description="Limping near Dhanmondi",
    )

    assert isinstance(brief, AIRescueBrief)
    assert brief.is_ai_suggestion is True
    assert brief.model_status == "ai_unavailable_manual_triage"
    assert brief.species_visible == "dog"
    assert "AI unavailable - manual triage" in brief.condition_summary_en
    assert brief.urgency == 0.75


def test_ai_triage_mocked_gemini_success_and_cache() -> None:
    service = AITriageService(api_key="fake-gemini-key", model="gemini-3.8-flash")
    calls = {"count": 0}
    image_bytes = _make_real_jpeg_bytes(1600, 1200)

    class _FakeModels:
        def generate_content(self, **kwargs: object) -> SimpleNamespace:
            calls["count"] += 1
            assert kwargs["model"] == "gemini-3.8-flash"
            return SimpleNamespace(text=json.dumps(_valid_brief_payload()))

    fake_client = SimpleNamespace(models=_FakeModels())

    with patch.object(service, "_build_client", return_value=fake_client):
        brief1 = service.analyze_image(
            image_bytes,
            species="dog",
            condition="injured",
            description="Limping near road",
        )
        brief2 = service.analyze_image(
            image_bytes,
            species="dog",
            condition="injured",
            description="Limping near road",
        )

    assert calls["count"] == 1
    assert brief1.model_status == "ok"
    assert brief1.is_ai_suggestion is True
    assert brief1.animal_detected is True
    assert brief1.species_visible == "dog"
    assert brief1.urgency == pytest.approx(0.72)
    assert all(eq.item in EQUIPMENT_VOCABULARY for eq in brief1.suggested_equipment)
    assert brief2 == brief1


def test_ai_triage_no_animal_detected_skips_urgency_and_injuries() -> None:
    service = AITriageService(api_key="fake-gemini-key")
    payload = _valid_brief_payload(
        animal_detected=False,
        animal_count=0,
        species_visible="none",
        urgency=0.9,
        visible_injuries=[{"body_part": "leg", "description": "should be cleared"}],
        signs_of_distress=["should be cleared"],
    )

    fake_client = SimpleNamespace(
        models=SimpleNamespace(
            generate_content=lambda **_kw: SimpleNamespace(text=json.dumps(payload))
        )
    )

    with patch.object(service, "_build_client", return_value=fake_client):
        brief = service.analyze_image(b"\xff\xd8\xff\xe0dummy")

    assert brief.model_status == "ok"
    assert brief.animal_detected is False
    assert brief.urgency == 0.0
    assert brief.visible_injuries == []
    assert brief.signs_of_distress == []
    assert brief.suggested_equipment == []


def test_ai_triage_species_mismatch_sets_warning() -> None:
    service = AITriageService(api_key="fake-gemini-key")
    payload = _valid_brief_payload(
        species_visible="dog",
        species_mismatch=False,
        species_mismatch_warning=None,
    )
    fake_client = SimpleNamespace(
        models=SimpleNamespace(
            generate_content=lambda **_kw: SimpleNamespace(text=json.dumps(payload))
        )
    )

    with patch.object(service, "_build_client", return_value=fake_client):
        brief = service.analyze_image(b"\xff\xd8\xff\xe0dummy", species="cat")

    assert brief.model_status == "ok"
    assert brief.species_mismatch is True
    assert brief.species_mismatch_warning is not None
    assert "cat" in brief.species_mismatch_warning
    assert "dog" in brief.species_mismatch_warning


def test_ai_triage_malformed_json_falls_back_gracefully() -> None:
    service = AITriageService(api_key="fake-gemini-key")
    fake_client = SimpleNamespace(
        models=SimpleNamespace(
            generate_content=lambda **_kw: SimpleNamespace(text="{not valid json")
        )
    )

    with patch.object(service, "_build_client", return_value=fake_client):
        brief = service.analyze_image(b"\xff\xd8\xff\xe0dummy", species="cat", condition="sick")

    assert brief.model_status == "ai_unavailable_manual_triage"
    assert brief.species_visible == "cat"
    assert brief.urgency == 0.6


def test_ai_triage_timeout_retries_then_succeeds() -> None:
    service = AITriageService(
        api_key="fake-gemini-key",
        max_retries=2,
        backoff_base_seconds=0.0,
    )
    attempts = {"count": 0}

    def _flaky_generate(**_kw: object) -> SimpleNamespace:
        attempts["count"] += 1
        if attempts["count"] == 1:
            raise TimeoutError("request timed out")
        return SimpleNamespace(text=json.dumps(_valid_brief_payload()))

    fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=_flaky_generate))

    with patch.object(service, "_build_client", return_value=fake_client):
        brief = service.analyze_image(b"\xff\xd8\xff\xe0dummy", species="dog")

    assert attempts["count"] == 2
    assert brief.model_status == "ok"


def test_ai_triage_http_429_retries_and_falls_back_without_leaking_key(
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret_key = "super-secret-gemini-api-key-12345"
    service = AITriageService(
        api_key=secret_key,
        max_retries=2,
        backoff_base_seconds=0.0,
    )
    attempts = {"count": 0}

    def _rate_limited(**_kw: object) -> SimpleNamespace:
        attempts["count"] += 1
        raise genai_errors.APIError(429, {"error": {"message": "429 RESOURCE_EXHAUSTED"}}, None)

    fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=_rate_limited))

    with patch.object(service, "_build_client", return_value=fake_client):
        brief = service.analyze_image(b"\xff\xd8\xff\xe0dummy", species="dog", condition="injured")

    assert attempts["count"] == 3  # initial + 2 retries
    assert brief.model_status == "ai_unavailable_manual_triage"
    assert secret_key not in caplog.text
