"""Pydantic schemas for animal rescue reports and AI triage suggestions."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import ConditionType, GeoPoint, ReportStatus


class DuplicateCandidate(BaseModel):
    """Candidate duplicate report returned by vector + spatial search."""

    report_id: str
    similarity: float = Field(..., ge=0.0, le=1.0)
    distance_m: float = Field(..., ge=0.0)


class AITriageSuggestion(BaseModel):
    """Advisory AI triage output; human volunteers retain final authority."""

    is_ai_suggestion: Literal[True] = True
    model_status: Literal["ok", "degraded_manual_triage"]
    animal_detected: bool | None = None
    species: str | None = None
    species_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    condition: ConditionType | None = None
    condition_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    severity: float | None = Field(default=None, ge=0.0, le=1.0)
    duplicate_candidates: list[DuplicateCandidate] = Field(default_factory=list)


class CreateReportRequest(BaseModel):
    """Request payload for POST /api/reports."""

    description: str | None = Field(default=None, max_length=2000)
    condition: ConditionType
    location: GeoPoint
    address_label: str | None = Field(default=None, max_length=300)
    storage_path: str | None = None
    run_ai_triage: bool = True


class PublicReportSummary(BaseModel):
    """Privacy-safe public report summary with coarse location only."""

    id: str
    description: str | None = None
    species: str | None = None
    condition: ConditionType
    severity: float | None = Field(default=None, ge=0.0, le=1.0)
    ai_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    is_ai_suggestion: bool = True
    coarse_location: GeoPoint
    address_label: str | None = None
    status: ReportStatus
    image_urls: list[str] = Field(default_factory=list)
    created_at: str


class CreateReportResponse(BaseModel):
    """Response payload for POST /api/reports (201 Created)."""

    report: PublicReportSummary
    ai_triage: AITriageSuggestion
    request_id: str
