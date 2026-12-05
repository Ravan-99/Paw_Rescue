"""Common Pydantic schemas matching docs/api/openapi.yaml."""

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class ReportStatus(StrEnum):
    """Lifecycle status of an animal rescue report."""

    PENDING = "Pending"
    ACCEPTED = "Accepted"
    IN_PROGRESS = "In Progress"
    RESCUED = "Rescued"
    CANCELLED = "Cancelled"
    DUPLICATE = "Duplicate"


class ConditionType(StrEnum):
    """Animal condition category."""

    INJURED = "injured"
    SICK = "sick"
    ABANDONED = "abandoned"
    NEEDS_ASSISTANCE = "needs_assistance"


class GeoPoint(BaseModel):
    """WGS-84 geographic coordinate."""

    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)


class ErrorDetail(BaseModel):
    """Structured error payload inside ErrorResponse."""

    code: str
    message: str
    details: dict[str, Any] | None = None


class ErrorResponse(BaseModel):
    """Standard API error envelope matching openapi.yaml."""

    error: ErrorDetail
    request_id: str
