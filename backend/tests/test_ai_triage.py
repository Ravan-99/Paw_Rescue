"""Unit tests for image validation, priority scoring, and lazy AI triage service."""

import math
from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.errors import APIError
from app.services.ai_triage import AITriageService, get_ai_triage_service
from app.services.image_validation import MAX_IMAGE_BYTES, validate_image_bytes
from app.services.priority import calculate_priority_score


class _FakeTensor:
    """Minimal 2D tensor stub supporting norm, matmul, transpose, and indexing."""

    def __init__(self, rows: list[list[float]]) -> None:
        self._rows = rows

    def unsqueeze(self, dim: int) -> "_FakeTensor":
        assert dim == 0
        return self

    def norm(self, dim: int = -1, keepdim: bool = True) -> "_FakeTensor":
        norms = [[math.sqrt(sum(v * v for v in row))] for row in self._rows]
        return _FakeTensor(norms)

    def __truediv__(self, other: "_FakeTensor") -> "_FakeTensor":
        return _FakeTensor(
            [
                [val / other._rows[r_idx][0] for val in row]
                for r_idx, row in enumerate(self._rows)
            ]
        )

    def __rmul__(self, scalar: float) -> "_FakeTensor":
        return _FakeTensor([[scalar * val for val in row] for row in self._rows])

    @property
    def T(self) -> "_FakeTensor":
        cols = len(self._rows[0])
        return _FakeTensor([[row[c] for row in self._rows] for c in range(cols)])

    def __matmul__(self, other: "_FakeTensor") -> "_FakeTensor":
        result: list[list[float]] = []
        for row in self._rows:
            out_row: list[float] = []
            for c_idx in range(len(other._rows[0])):
                dot = sum(row[k] * other._rows[k][c_idx] for k in range(len(row)))
                out_row.append(dot)
            result.append(out_row)
        return _FakeTensor(result)

    def __getitem__(self, idx: int) -> "_FakeTensor":
        return _FakeTensor([self._rows[idx]])

    def cpu(self) -> "_FakeTensor":
        return self

    def tolist(self) -> list[float] | list[list[float]]:
        if len(self._rows) == 1:
            return list(self._rows[0])
        return [list(r) for r in self._rows]


class _FakeTorch:
    @staticmethod
    def no_grad() -> nullcontext[None]:
        return nullcontext()

    @staticmethod
    def softmax(tensor: _FakeTensor, dim: int = -1) -> _FakeTensor:
        out_rows: list[list[float]] = []
        for row in tensor._rows:
            max_v = max(row)
            exps = [math.exp(v - max_v) for v in row]
            total = sum(exps)
            out_rows.append([e / total for e in exps])
        return _FakeTensor(out_rows)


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
# AI Triage Service tests
# ---------------------------------------------------------------------------


def test_ai_triage_service_starts_unloaded() -> None:
    service = AITriageService(ai_enabled=False)
    assert service.is_loaded() is False
    assert get_ai_triage_service().is_loaded() is False


def test_ai_triage_returns_degraded_when_disabled() -> None:
    service = AITriageService(ai_enabled=False)
    result = service.analyze_image(b"\xff\xd8\xff\xe0dummy")

    assert service.is_loaded() is False
    assert result == {
        "is_ai_suggestion": True,
        "model_status": "degraded_manual_triage",
        "animal_detected": None,
        "species": None,
        "species_confidence": None,
        "condition": None,
        "condition_confidence": None,
        "severity": None,
        "embedding": None,
    }


def test_ai_triage_graceful_fallback_on_load_runtime_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    service = AITriageService(ai_enabled=True)

    with patch.object(service, "_load_models", side_effect=RuntimeError("weights unavailable")):
        result = service.analyze_image(b"\xff\xd8\xff\xe0dummy")

    assert result["is_ai_suggestion"] is True
    assert result["model_status"] == "degraded_manual_triage"
    assert result["animal_detected"] is None
    assert result["embedding"] is None
    assert "weights unavailable" in caplog.text


def test_ai_triage_mocked_yolo_and_clip_returns_normalized_embedding() -> None:
    service = AITriageService(ai_enabled=True)

    class _FakePILImage:
        @staticmethod
        def open(_buf: object) -> SimpleNamespace:
            return SimpleNamespace(convert=lambda _mode: "rgb_image")

    class _FakeYOLO:
        def __call__(self, _image: object, verbose: bool = False) -> list[SimpleNamespace]:
            boxes = [
                SimpleNamespace(cls=[0], conf=[0.98]),  # person (ignored)
                SimpleNamespace(cls=[16], conf=[0.92]),  # dog
            ]
            names = {0: "person", 16: "dog"}
            return [SimpleNamespace(boxes=boxes, names=names)]

    class _FakeCLIPModel:
        def encode_image(self, _tensor: _FakeTensor) -> _FakeTensor:
            # 512-d unnormalized vector
            vec = [float((i % 7) + 1) for i in range(512)]
            return _FakeTensor([vec])

        def encode_text(self, tokens: list[str]) -> _FakeTensor:
            # Return distinct 512-d vectors so the first prompt wins cleanly
            rows: list[list[float]] = []
            for idx, _prompt in enumerate(tokens):
                if idx == 0:
                    rows.append([float((i % 7) + 1) for i in range(512)])
                else:
                    rows.append([0.001 if i != idx else 1.0 for i in range(512)])
            return _FakeTensor(rows)

    def _fake_load() -> None:
        service._torch = _FakeTorch()
        service._pil_image = _FakePILImage()
        service._yolo = _FakeYOLO()
        service._clip_model = _FakeCLIPModel()
        service._clip_preprocess = lambda _img: _FakeTensor([[1.0, 2.0]])
        service._clip_tokenizer = lambda prompts: prompts

    with patch.object(service, "_load_models", side_effect=_fake_load):
        result = service.analyze_image(b"\xff\xd8\xff\xe0dummy")

    assert service.is_loaded() is True
    assert result["is_ai_suggestion"] is True
    assert result["model_status"] == "ok"
    assert result["animal_detected"] is True
    assert result["species"] == "dog"
    assert result["species_confidence"] == 0.92
    assert result["condition"] == "injured"
    assert 0.0 <= result["condition_confidence"] <= 1.0
    assert 0.0 <= result["severity"] <= 1.0

    embedding = result["embedding"]
    assert isinstance(embedding, list)
    assert len(embedding) == 512
    norm_sq = sum(x * x for x in embedding)
    assert math.isclose(norm_sq, 1.0, rel_tol=1e-4)
