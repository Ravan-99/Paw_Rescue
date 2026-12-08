"""Pydantic schemas for animal rescue reports and AI triage suggestions."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.ai_brief import AIRescueBrief
from app.schemas.common import ConditionType, GeoPoint, ReportStatus

TransportMode = Literal["walking", "bike", "car", "rickshaw"]


class DuplicateCandidate(BaseModel):
    """Candidate duplicate report returned by PostGIS + same-species search."""

    report_id: str
    similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    distance_m: float = Field(..., ge=0.0)


class AITriageSuggestion(BaseModel):
    """Advisory AI triage output; human volunteers retain final authority."""

    is_ai_suggestion: Literal[True] = True
    model_status: Literal["ok", "ai_unavailable_manual_triage", "degraded_manual_triage"]
    animal_detected: bool | None = None
    species: str | None = None
    species_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    condition: ConditionType | None = None
    condition_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    severity: float | None = Field(default=None, ge=0.0, le=1.0)
    duplicate_candidates: list[DuplicateCandidate] = Field(default_factory=list)


class CreateReportRequest(BaseModel):
    """Request payload for POST /api/reports."""

    species: str | None = Field(default=None, max_length=100)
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
    ai_rescue_brief: dict[str, Any] | None = None
    coarse_location: GeoPoint
    address_label: str | None = None
    status: ReportStatus
    image_urls: list[str] = Field(default_factory=list)
    escalated_at: str | None = None
    alert_radius_km: float | None = None
    created_at: str


class CreateReportResponse(BaseModel):
    """Response payload for POST /api/reports (201 Created)."""

    report: PublicReportSummary
    ai_rescue_brief: AIRescueBrief
    ai_triage: AITriageSuggestion | None = None
    duplicate_candidates: list[DuplicateCandidate] = Field(default_factory=list)
    request_id: str


class PaginatedReports(BaseModel):
    """Paginated list of privacy-safe public report summaries."""

    items: list[PublicReportSummary]
    page: int = Field(..., ge=1)
    per_page: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)
    request_id: str


class VolunteerReportDetail(PublicReportSummary):
    """Detailed report payload with exact coordinates for verified rescuers."""

    exact_location: GeoPoint
    distance_km: float | None = None
    priority_score: float | None = None
    duplicate_candidates: list[DuplicateCandidate] = Field(default_factory=list)


class VolunteerRegisterRequest(BaseModel):
    """Request payload for POST /api/volunteers/register."""

    role: Literal["volunteer", "organization"]
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    organization_name: str | None = Field(default=None, max_length=150)
    area: str | None = Field(default=None, max_length=150)
    proof_note: str | None = Field(default=None, max_length=1000)
    language: Literal["en", "bn"] = "en"


class VolunteerAvailabilityRequest(BaseModel):
    """Request payload for PATCH /api/volunteers/availability."""

    is_on_duty: bool
    share_location: bool | None = None
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lng: float | None = Field(default=None, ge=-180.0, le=180.0)

    @model_validator(mode="after")
    def _check_lat_lng_pair(self) -> "VolunteerAvailabilityRequest":
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Both lat and lng must be provided together")
        return self


class VerifyVolunteerRequest(BaseModel):
    """Request payload for PATCH /api/admin/volunteers/<profile_id>/verify."""

    is_verified: bool


class ReverseGeocodeResponse(BaseModel):
    """Response payload for GET /api/geocode/reverse."""

    address_label: str | None = None
    request_id: str


class UpdateStatusRequest(BaseModel):
    """Request payload for PATCH /api/reports/<report_id>/status."""

    status: ReportStatus
    note: str | None = Field(default=None, max_length=500)


class AIFeedbackRequest(BaseModel):
    """Request payload for POST /api/reports/<report_id>/ai-feedback."""

    field: Literal["species", "condition", "severity"]
    ai_value: str
    human_value: str


class DuplicateConfirmRequest(BaseModel):
    """Request payload for POST /api/duplicates/<report_id>/confirm."""

    duplicate_of: str
    action: Literal["merge", "unmerge"]


class LiveLocationUpdateRequest(BaseModel):
    """Request payload for POST /api/reports/<report_id>/live-location."""

    model_config = ConfigDict(allow_inf_nan=False)

    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    heading: float | None = Field(default=None, ge=0.0, le=360.0)
    speed: float | None = Field(default=None, ge=0.0)
    accuracy: float | None = Field(default=None, ge=0.0)
    transport_mode: TransportMode = "bike"
    is_paused: bool = False
    arrived: bool = False
    client_ts: datetime | None = None


class ReleaseCaseRequest(BaseModel):
    """Request payload for POST /api/reports/<report_id>/release."""

    reason: str | None = Field(default=None, max_length=300)


class VolunteerLiveLocationSnapshot(BaseModel):
    """Last-known live volunteer location snapshot for an active rescue case."""

    case_id: str
    volunteer_id: str
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    heading: float | None = Field(default=None, ge=0.0, le=360.0)
    speed: float | None = Field(default=None, ge=0.0)
    accuracy: float | None = Field(default=None, ge=0.0)
    transport_mode: TransportMode = "bike"
    is_paused: bool = False
    arrived_at: str | None = None
    client_ts: str
    updated_at: str


class AssignedVolunteerPublicInfo(BaseModel):
    """Privacy-safe assigned volunteer summary (never includes phone or contact info)."""

    id: str
    first_name: str
    is_verified: bool
    role: str | None = None


class LiveLocationUpdateResponse(BaseModel):
    """Response payload for POST /api/reports/<report_id>/live-location."""

    live_location: VolunteerLiveLocationSnapshot
    request_id: str


class LiveStateResponse(BaseModel):
    """Response payload for GET /api/reports/<report_id>/live-state."""

    report_id: str
    status: ReportStatus
    coarse_location: GeoPoint
    exact_location: GeoPoint | None = None
    assigned_volunteer: AssignedVolunteerPublicInfo | None = None
    live_location: VolunteerLiveLocationSnapshot | None = None
    request_id: str


class ReleaseCaseResponse(BaseModel):
    """Response payload for POST /api/reports/<report_id>/release."""

    id: str
    status: ReportStatus
    request_id: str
