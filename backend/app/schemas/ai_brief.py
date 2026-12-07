"""Pydantic schemas for Gemini Vision AI Rescue Brief."""

from typing import Literal

from pydantic import BaseModel, Field

EQUIPMENT_VOCABULARY: tuple[str, ...] = (
    "net",
    "blanket/towel",
    "carrier/crate",
    "leash/muzzle",
    "gloves",
    "first-aid kit",
    "stretcher/board",
    "water",
    "transport vehicle",
)

EquipmentItem = Literal[
    "net",
    "blanket/towel",
    "carrier/crate",
    "leash/muzzle",
    "gloves",
    "first-aid kit",
    "stretcher/board",
    "water",
    "transport vehicle",
]


class VisibleInjury(BaseModel):
    """A visible injury observation on the animal."""

    body_part: str
    description: str


class SuggestedEquipment(BaseModel):
    """Advisory equipment suggestion for responding volunteers."""

    item: EquipmentItem
    reason: str
    label: Literal["suggestion"] = "suggestion"


class AIRescueBrief(BaseModel):
    """Structured advisory AI Rescue Brief returned by Gemini Vision or manual fallback."""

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
    is_ai_suggestion: Literal[True] = True
    model_status: Literal["ok", "ai_unavailable_manual_triage"]
