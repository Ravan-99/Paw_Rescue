"""Structured API error types and response builders."""

import uuid
from typing import Any

from flask import Response, g, jsonify

from app.schemas.common import ErrorDetail, ErrorResponse


class APIError(Exception):
    """Application-level HTTP error rendered as ErrorResponse JSON."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details


def get_request_id() -> str:
    """Return the current request ID from flask.g or generate a fallback UUID."""
    request_id = getattr(g, "request_id", None)
    if not request_id:
        request_id = str(uuid.uuid4())
        g.request_id = request_id
    return request_id


def build_error_response(
    code: str,
    message: str,
    status_code: int,
    details: dict[str, Any] | None = None,
) -> tuple[Response, int]:
    """Build a Flask JSON response conforming to the OpenAPI ErrorResponse schema."""
    payload = ErrorResponse(
        error=ErrorDetail(code=code, message=message, details=details),
        request_id=get_request_id(),
    )
    return jsonify(payload.model_dump(exclude_none=True)), status_code
