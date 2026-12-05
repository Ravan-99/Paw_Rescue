"""Lazy-loaded CPU-friendly AI triage service (YOLO + OpenCLIP) with graceful fallback."""

import io
import logging
import os
import threading
from typing import Any

from flask import current_app, has_app_context

logger = logging.getLogger(__name__)

COCO_ANIMAL_CLASSES: frozenset[str] = frozenset(
    {
        "bird",
        "cat",
        "dog",
        "horse",
        "sheep",
        "cow",
        "elephant",
        "bear",
        "zebra",
        "giraffe",
    }
)

CONDITION_PROMPTS: dict[str, str] = {
    "injured": "a photo of an injured stray animal with visible wounds or bleeding",
    "sick": "a photo of a sick, weak, or malnourished stray animal",
    "abandoned": "a photo of an abandoned stray animal alone on the street",
    "needs_assistance": "a photo of a stray animal needing rescue or assistance",
}

SEVERITY_ANCHORS: list[tuple[str, float]] = [
    ("a photo of a healthy, calm, unharmed animal", 0.1),
    ("a photo of a mildly distressed or uncomfortable stray animal", 0.5),
    ("a photo of a severely injured, bleeding, or critical animal", 0.95),
]


def _degraded_response() -> dict[str, Any]:
    """Return a safe fallback payload when AI triage is disabled or fails."""
    return {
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


class AITriageService:
    """Lazy-loaded holder for YOLO animal detection and OpenCLIP zero-shot triage."""

    def __init__(
        self,
        ai_enabled: bool | None = None,
        yolo_model_name: str = "yolov8n.pt",
        clip_model_name: str = "ViT-B-32",
        clip_pretrained: str = "laion2b_s34b_b79k",
    ) -> None:
        self._ai_enabled = ai_enabled
        self._yolo_model_name = yolo_model_name
        self._clip_model_name = clip_model_name
        self._clip_pretrained = clip_pretrained

        self._lock = threading.Lock()
        self._yolo: Any = None
        self._clip_model: Any = None
        self._clip_preprocess: Any = None
        self._clip_tokenizer: Any = None
        self._torch: Any = None
        self._pil_image: Any = None

    def is_loaded(self) -> bool:
        """Return True only when both YOLO and CLIP models are loaded in memory."""
        return (
            self._yolo is not None
            and self._clip_model is not None
            and self._clip_preprocess is not None
        )

    def _is_ai_enabled(self) -> bool:
        """Resolve whether AI triage is enabled via explicit flag, Flask config, or env."""
        if self._ai_enabled is not None:
            return self._ai_enabled
        if has_app_context():
            return bool(current_app.config.get("AI_ENABLED", False))
        return os.getenv("AI_ENABLED", "false").strip().lower() in {"1", "true", "yes"}

    def _load_models(self) -> None:
        """Lazy-import heavy ML dependencies and load YOLO + CLIP weights on CPU."""
        with self._lock:
            if self.is_loaded():
                return

            import open_clip  # noqa: PLC0415
            import torch  # noqa: PLC0415
            from PIL import Image  # noqa: PLC0415
            from ultralytics import YOLO  # noqa: PLC0415

            yolo = YOLO(self._yolo_model_name)
            clip_model, _, clip_preprocess = open_clip.create_model_and_transforms(
                self._clip_model_name,
                pretrained=self._clip_pretrained,
                device="cpu",
            )
            clip_model.eval()
            clip_tokenizer = open_clip.get_tokenizer(self._clip_model_name)

            self._torch = torch
            self._pil_image = Image
            self._yolo = yolo
            self._clip_model = clip_model
            self._clip_preprocess = clip_preprocess
            self._clip_tokenizer = clip_tokenizer

    def _extract_animal_detection(
        self,
        image: Any,
    ) -> tuple[bool, str | None, float | None]:
        """Run YOLO inference and return (animal_detected, species, confidence)."""
        results = self._yolo(image, verbose=False)
        if not results:
            return False, None, None

        first = results[0]
        boxes = getattr(first, "boxes", None)
        names = getattr(first, "names", {})
        if boxes is None or len(boxes) == 0:
            return False, None, None

        best_species: str | None = None
        best_conf = -1.0

        for box in boxes:
            cls_idx = int(box.cls[0]) if hasattr(box.cls, "__getitem__") else int(box.cls)
            conf_val = float(box.conf[0]) if hasattr(box.conf, "__getitem__") else float(box.conf)
            label = str(names.get(cls_idx, "")).strip().lower()
            if label in COCO_ANIMAL_CLASSES and conf_val > best_conf:
                best_species = label
                best_conf = conf_val

        if best_species is None:
            return False, None, None
        return True, best_species, round(best_conf, 4)

    def _score_clip_prompts(
        self,
        image_features: Any,
        prompts: list[str],
    ) -> list[float]:
        """Compute softmax probabilities for a list of text prompts against image features."""
        tokens = self._clip_tokenizer(prompts)
        text_features = self._clip_model.encode_text(tokens)
        text_features = text_features / text_features.norm(dim=-1, keepdim=True)
        logits = 100.0 * (image_features @ text_features.T)
        probs = self._torch.softmax(logits, dim=-1)[0]
        return [float(p) for p in probs.cpu().tolist()]

    def analyze_image(self, image_bytes: bytes) -> dict[str, Any]:
        """Analyze image bytes and return advisory AI triage fields or degraded fallback."""
        if not self._is_ai_enabled():
            return _degraded_response()

        try:
            if not self.is_loaded():
                self._load_models()

            image = self._pil_image.open(io.BytesIO(image_bytes)).convert("RGB")
            animal_detected, species, species_confidence = self._extract_animal_detection(image)

            with self._torch.no_grad():
                image_tensor = self._clip_preprocess(image).unsqueeze(0)
                image_features = self._clip_model.encode_image(image_tensor)
                image_features = image_features / image_features.norm(dim=-1, keepdim=True)
                embedding = [float(x) for x in image_features[0].cpu().tolist()]

                condition_labels = list(CONDITION_PROMPTS.keys())
                condition_prompts = [CONDITION_PROMPTS[k] for k in condition_labels]
                condition_probs = self._score_clip_prompts(image_features, condition_prompts)
                best_idx = max(range(len(condition_probs)), key=lambda i: condition_probs[i])
                condition = condition_labels[best_idx]
                condition_confidence = round(condition_probs[best_idx], 4)

                severity_prompts = [prompt for prompt, _ in SEVERITY_ANCHORS]
                severity_weights = [weight for _, weight in SEVERITY_ANCHORS]
                severity_probs = self._score_clip_prompts(image_features, severity_prompts)
                raw_severity = sum(
                    p * w for p, w in zip(severity_probs, severity_weights, strict=True)
                )
                severity = round(min(1.0, max(0.0, raw_severity)), 4)

            return {
                "is_ai_suggestion": True,
                "model_status": "ok",
                "animal_detected": animal_detected,
                "species": species,
                "species_confidence": species_confidence,
                "condition": condition,
                "condition_confidence": condition_confidence,
                "severity": severity,
                "embedding": embedding,
            }
        except Exception as exc:
            logger.warning("AI triage failed; falling back to manual triage: %s", exc)
            return _degraded_response()


_default_service: AITriageService | None = None
_service_lock = threading.Lock()


def get_ai_triage_service() -> AITriageService:
    """Return the process-wide lazy AITriageService singleton."""
    global _default_service
    with _service_lock:
        if _default_service is None:
            _default_service = AITriageService()
        return _default_service
