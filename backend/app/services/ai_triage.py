"""Gemini Vision AI Rescue Brief service with compression, retries, caching, and fallback."""

import hashlib
import io
import logging
import os
import threading
import time
from typing import Any, Literal

from flask import current_app, has_app_context
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, ValidationError

from app.schemas.ai_brief import (
    EQUIPMENT_VOCABULARY,
    AIRescueBrief,
    SuggestedEquipment,
    VisibleInjury,
)

logger = logging.getLogger(__name__)

_MAX_CACHE_ENTRIES = 256
_MAX_IMAGE_DIMENSION = 768
_DEFAULT_CONDITION_URGENCY: dict[str, float] = {
    "injured": 0.75,
    "sick": 0.6,
    "abandoned": 0.4,
    "needs_assistance": 0.5,
}

_SYSTEM_INSTRUCTION = """You are an animal rescue visual triage assistant for PawRescue.
Analyze the provided photo alongside the reporter's stated species, condition, and description.
Follow these strict rules:
1. Describe ONLY what is directly visible in the image or explicitly stated by the reporter.
2. If something cannot be determined reliably from the image, output "unclear"
   (and list the field name in unclear_fields) instead of guessing.
3. NEVER provide medical diagnosis, prescriptions, or veterinary treatment advice.
4. Phrase every entry in signs_of_distress as "possible signs of ..."
   (never state certain pain or diagnosis).
5. If animal_detected is false, skip injury/urgency guesses: set urgency to 0.0,
   visible_injuries to [], signs_of_distress to [], suggested_equipment to [],
   species_visible to "none", and animal_count to 0.
6. Never overwrite or ignore the reporter's stated species; if the visible animal
   clearly differs from the reporter's stated species, set species_mismatch=true
   and provide a brief species_mismatch_warning.
7. Keep condition_summary_en concise (1-2 sentences in English) and
   condition_summary_bn as its accurate Bengali translation.
8. Only choose suggested_equipment items from the allowed vocabulary: net,
   blanket/towel, carrier/crate, leash/muzzle, gloves, first-aid kit,
   stretcher/board, water, transport vehicle. Every item must have label="suggestion".
"""


class _GeminiBriefPayload(BaseModel):
    """Structured schema passed to Gemini response_schema."""

    animal_detected: bool
    animal_count: int | Literal["unclear"]
    species_visible: str
    condition_summary_en: str
    condition_summary_bn: str
    visible_injuries: list[VisibleInjury] = Field(default_factory=list)
    signs_of_distress: list[str] = Field(default_factory=list)
    mobility: Literal["can_move", "cannot_move", "unclear"]
    likely_situation: str
    urgency: float = Field(..., ge=0.0, le=1.0)
    confidence: float = Field(..., ge=0.0, le=1.0)
    unclear_fields: list[str] = Field(default_factory=list)
    suggested_equipment: list[SuggestedEquipment] = Field(default_factory=list)
    species_mismatch: bool = False
    species_mismatch_warning: str | None = None


def build_manual_fallback_brief(
    *,
    species: str | None = None,
    condition: str | None = None,
    description: str | None = None,
) -> AIRescueBrief:
    """Build a safe fallback AIRescueBrief from reporter inputs when Gemini is unavailable."""
    clean_species = (species or "").strip() or "unclear"
    clean_condition = (condition or "").strip()
    clean_desc = (description or "").strip()

    parts = ["AI unavailable - manual triage."]
    if clean_condition:
        parts.append(f"Reported condition: {clean_condition}.")
    if clean_desc:
        parts.append(clean_desc)

    urgency = _DEFAULT_CONDITION_URGENCY.get(clean_condition.lower(), 0.5)

    return AIRescueBrief(
        animal_detected=bool(species and species.strip()),
        animal_count="unclear",
        species_visible=clean_species,
        condition_summary_en=" ".join(parts),
        condition_summary_bn="AI অনুপলব্ধ - ম্যানুয়াল ট্রায়াজ প্রয়োজন।",
        visible_injuries=[],
        signs_of_distress=[],
        mobility="unclear",
        likely_situation=clean_desc or clean_condition or "AI unavailable - manual triage",
        urgency=urgency,
        confidence=0.0,
        unclear_fields=["ai_triage"],
        suggested_equipment=[],
        species_mismatch=False,
        species_mismatch_warning=None,
        is_ai_suggestion=True,
        model_status="ai_unavailable_manual_triage",
    )


_MAX_DECODED_PIXELS = 25_000_000


def _compress_image_for_gemini(image_bytes: bytes) -> tuple[bytes, str]:
    """Resize and JPEG-compress an image via Pillow before sending to Gemini."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            width, height = img.size
            if width <= 0 or height <= 0 or (width * height) > _MAX_DECODED_PIXELS:
                raise ValueError("Image dimensions exceed maximum allowed pixel budget")
            rgb = img.convert("RGB")
            rgb.thumbnail((_MAX_IMAGE_DIMENSION, _MAX_IMAGE_DIMENSION))
            buf = io.BytesIO()
            rgb.save(buf, format="JPEG", quality=80, optimize=True)
            return buf.getvalue(), "image/jpeg"
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
        return image_bytes, "image/jpeg"


def _is_retryable_gemini_error(exc: Exception) -> bool:
    """Return True for transient timeouts, 5xx errors, or HTTP 429 rate limits."""
    if isinstance(exc, TimeoutError):
        return True
    if isinstance(exc, genai_errors.APIError):
        code = getattr(exc, "code", None)
        if code in {429, 500, 502, 503, 504}:
            return True
    msg = str(exc).lower()
    return any(tok in msg for tok in ("429", "resource_exhausted", "timeout", "timed out", "503"))


def _normalize_brief(
    payload: _GeminiBriefPayload,
    *,
    reported_species: str | None,
) -> AIRescueBrief:
    """Enforce safety invariants on Gemini's structured output."""
    if not payload.animal_detected:
        return AIRescueBrief(
            animal_detected=False,
            animal_count=0,
            species_visible="none",
            condition_summary_en=payload.condition_summary_en or "No animal detected in photo.",
            condition_summary_bn=payload.condition_summary_bn or "ছবিতে কোনো প্রাণী শনাক্ত হয়নি।",
            visible_injuries=[],
            signs_of_distress=[],
            mobility="unclear",
            likely_situation=payload.likely_situation or "No animal visible",
            urgency=0.0,
            confidence=round(min(1.0, max(0.0, payload.confidence)), 4),
            unclear_fields=list(payload.unclear_fields),
            suggested_equipment=[],
            species_mismatch=False,
            species_mismatch_warning=None,
            is_ai_suggestion=True,
            model_status="ok",
        )

    distress = [
        item if "possible sign" in item.lower() else f"Possible signs of {item}"
        for item in payload.signs_of_distress
        if item and item.strip()
    ]
    equipment = [
        eq
        for eq in payload.suggested_equipment
        if eq.item in EQUIPMENT_VOCABULARY
    ]

    species_mismatch = payload.species_mismatch
    species_mismatch_warning = payload.species_mismatch_warning
    if reported_species and payload.species_visible:
        rep_norm = reported_species.strip().lower()
        vis_norm = payload.species_visible.strip().lower()
        if (
            rep_norm
            and vis_norm not in {"unclear", "unknown", "none"}
            and rep_norm != vis_norm
            and rep_norm not in vis_norm
            and vis_norm not in rep_norm
        ):
            species_mismatch = True
            if not species_mismatch_warning:
                species_mismatch_warning = (
                    f"Reporter selected '{reported_species.strip()}', "
                    f"but photo appears to show '{payload.species_visible.strip()}'."
                )

    return AIRescueBrief(
        animal_detected=True,
        animal_count=payload.animal_count,
        species_visible=payload.species_visible or "unclear",
        condition_summary_en=payload.condition_summary_en,
        condition_summary_bn=payload.condition_summary_bn,
        visible_injuries=list(payload.visible_injuries),
        signs_of_distress=distress,
        mobility=payload.mobility,
        likely_situation=payload.likely_situation,
        urgency=round(min(1.0, max(0.0, payload.urgency)), 4),
        confidence=round(min(1.0, max(0.0, payload.confidence)), 4),
        unclear_fields=list(payload.unclear_fields),
        suggested_equipment=equipment,
        species_mismatch=species_mismatch,
        species_mismatch_warning=species_mismatch_warning,
        is_ai_suggestion=True,
        model_status="ok",
    )


class AITriageService:
    """Gemini Vision AI Rescue Brief service with caching, retries, and manual fallback."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        timeout_seconds: float | None = None,
        max_retries: int | None = None,
        backoff_base_seconds: float = 0.5,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._timeout_seconds = timeout_seconds
        self._max_retries = max_retries
        self._backoff_base_seconds = backoff_base_seconds
        self._cache: dict[tuple[str, str, str, str], AIRescueBrief] = {}
        self._cache_lock = threading.Lock()

    def _resolve_config(self) -> tuple[str, str, float, int]:
        api_key = self._api_key
        if api_key is None:
            api_key = (
                str(current_app.config.get("GEMINI_API_KEY", ""))
                if has_app_context()
                else os.getenv("GEMINI_API_KEY", "")
            )

        model = self._model
        if model is None:
            model = (
                str(current_app.config.get("GEMINI_MODEL", "gemini-3.8-flash"))
                if has_app_context()
                else os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
            )

        timeout_seconds = self._timeout_seconds
        if timeout_seconds is None:
            raw_timeout = (
                current_app.config.get("GEMINI_TIMEOUT_SECONDS", 15.0)
                if has_app_context()
                else os.getenv("GEMINI_TIMEOUT_SECONDS", "15")
            )
            timeout_seconds = float(raw_timeout)

        max_retries = self._max_retries
        if max_retries is None:
            raw_retries = (
                current_app.config.get("GEMINI_MAX_RETRIES", 2)
                if has_app_context()
                else os.getenv("GEMINI_MAX_RETRIES", "2")
            )
            max_retries = int(raw_retries)

        return api_key.strip(), model.strip() or "gemini-3.8-flash", timeout_seconds, max_retries

    def is_configured(self) -> bool:
        """Return True when GEMINI_API_KEY is configured."""
        api_key, _, _, _ = self._resolve_config()
        return bool(api_key)

    def clear_cache(self) -> None:
        """Clear the in-memory rescue brief cache."""
        with self._cache_lock:
            self._cache.clear()

    def _build_client(self, api_key: str) -> genai.Client:
        return genai.Client(api_key=api_key)

    def analyze_image(
        self,
        image_bytes: bytes,
        *,
        species: str | None = None,
        condition: str | None = None,
        description: str | None = None,
    ) -> AIRescueBrief:
        """Analyze an animal photo with Gemini Vision and return an AIRescueBrief."""
        api_key, model, timeout_seconds, max_retries = self._resolve_config()
        if not api_key:
            return build_manual_fallback_brief(
                species=species,
                condition=condition,
                description=description,
            )

        image_hash = hashlib.sha256(image_bytes).hexdigest()
        cache_key = (
            image_hash,
            (species or "").strip().lower(),
            (condition or "").strip().lower(),
            (description or "").strip(),
        )
        with self._cache_lock:
            cached = self._cache.get(cache_key)
            if cached is not None:
                return cached

        compressed_bytes, mime_type = _compress_image_for_gemini(image_bytes)
        prompt = (
            f"Reporter stated species: {species or 'not provided'}\n"
            f"Reporter stated condition: {condition or 'not provided'}\n"
            f"Reporter description: {description or 'not provided'}\n"
            "Analyze the attached image and produce the structured AIRescueBrief JSON."
        )

        last_exc: Exception | None = None
        try:
            client = self._build_client(api_key)
        except Exception as exc:
            logger.warning("Gemini client setup failed; falling back to manual triage: %s", exc)
            return build_manual_fallback_brief(
                species=species,
                condition=condition,
                description=description,
            )

        config = types.GenerateContentConfig(
            system_instruction=_SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=_GeminiBriefPayload,
            temperature=0.1,
            thinking_config=types.ThinkingConfig(thinking_budget=0),
            http_options=types.HttpOptions(timeout=max(1000, int(timeout_seconds * 1000))),
        )
        contents: list[Any] = [
            types.Part.from_bytes(data=compressed_bytes, mime_type=mime_type),
            prompt,
        ]

        for attempt in range(max_retries + 1):
            try:
                response = client.models.generate_content(
                    model=model,
                    contents=contents,
                    config=config,
                )
                raw_text = getattr(response, "text", None)
                if not raw_text:
                    raise ValueError("Empty response text from Gemini")
                parsed = _GeminiBriefPayload.model_validate_json(raw_text)
                brief = _normalize_brief(parsed, reported_species=species)
                with self._cache_lock:
                    if len(self._cache) >= _MAX_CACHE_ENTRIES:
                        oldest_key = next(iter(self._cache))
                        del self._cache[oldest_key]
                    self._cache[cache_key] = brief
                return brief
            except (ValidationError, ValueError) as exc:
                last_exc = exc
                logger.warning("Gemini returned malformed AIRescueBrief: %s", type(exc).__name__)
                break
            except Exception as exc:
                last_exc = exc
                if attempt < max_retries and _is_retryable_gemini_error(exc):
                    delay = self._backoff_base_seconds * (2**attempt)
                    logger.warning(
                        "Gemini request failed (%s); retrying in %.2fs (attempt %d/%d)",
                        type(exc).__name__,
                        delay,
                        attempt + 1,
                        max_retries,
                    )
                    time.sleep(delay)
                    continue
                logger.warning("Gemini triage failed (%s); falling back", type(exc).__name__)
                break

        if last_exc is not None:
            return build_manual_fallback_brief(
                species=species,
                condition=condition,
                description=description,
            )
        return build_manual_fallback_brief(
            species=species,
            condition=condition,
            description=description,
        )


_default_service: AITriageService | None = None
_service_lock = threading.Lock()


def get_ai_triage_service() -> AITriageService:
    """Return the process-wide AITriageService singleton."""
    global _default_service
    with _service_lock:
        if _default_service is None:
            _default_service = AITriageService()
        return _default_service
