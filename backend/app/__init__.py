"""PawRescue Flask application factory."""

import json
import uuid
from typing import Any

from flask import Flask, Response, g, request
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from pydantic import ValidationError
from werkzeug.exceptions import HTTPException

from app.config import Settings
from app.errors import APIError, build_error_response, get_request_id

limiter = Limiter(key_func=get_remote_address)

from app.routes.account import account_bp  # noqa: E402
from app.routes.duplicates import duplicates_bp  # noqa: E402
from app.routes.geocode import geocode_bp  # noqa: E402
from app.routes.health import health_bp  # noqa: E402
from app.routes.reports import reports_bp  # noqa: E402
from app.routes.routing import routing_bp  # noqa: E402
from app.routes.triage import triage_bp  # noqa: E402
from app.routes.volunteers import volunteers_bp  # noqa: E402


def create_app(test_config: dict[str, Any] | None = None) -> Flask:
    """Create and configure the PawRescue Flask application."""
    app = Flask(__name__)
    settings = Settings()

    app.config.update(
        APP_ENV=settings.app_env,
        DEBUG=settings.debug,
        TESTING=settings.testing,
        MAX_CONTENT_LENGTH=2 * 1024 * 1024,
        RATELIMIT_ENABLED=settings.rate_limit_enabled,
        RATELIMIT_DEFAULT=settings.rate_limit_default,
        SUPABASE_URL=settings.supabase_url,
        SUPABASE_ANON_KEY=settings.supabase_anon_key,
        SUPABASE_SERVICE_ROLE_KEY=settings.supabase_service_role_key,
        SUPABASE_JWT_SECRET=settings.supabase_jwt_secret,
        SUPABASE_JWKS_URL=settings.resolved_jwks_url,
        SUPABASE_JWT_AUDIENCE=settings.supabase_jwt_audience,
        GEMINI_API_KEY=settings.gemini_api_key,
        GEMINI_MODEL=settings.gemini_model,
        GEMINI_TIMEOUT_SECONDS=settings.gemini_timeout_seconds,
        GEMINI_MAX_RETRIES=settings.gemini_max_retries,
        DUPLICATE_RADIUS_METERS=settings.duplicate_radius_meters,
        DUPLICATE_WINDOW_HOURS=settings.duplicate_window_hours,
        ALERT_RADIUS_KM=settings.alert_radius_km,
        ESCALATION_TIMEOUT_MINUTES=settings.escalation_timeout_minutes,
        ESCALATION_RADIUS_KM=settings.escalation_radius_km,
        AI_ENABLED=settings.ai_enabled,
        AI_LOADED=False,
        LOG_LEVEL=settings.log_level,
        NOMINATIM_USER_AGENT=settings.nominatim_user_agent,
        ORS_API_KEY=settings.ors_api_key,
        ROUTING_CACHE_TTL_SECONDS=settings.routing_cache_ttl_seconds,
    )

    if test_config:
        app.config.update(test_config)

    CORS(app, resources={r"/api/*": {"origins": settings.cors_origins_list}})
    limiter.init_app(app)

    _register_request_id_hooks(app)
    _register_error_handlers(app)
    app.register_blueprint(health_bp)
    app.register_blueprint(triage_bp)
    app.register_blueprint(reports_bp)
    app.register_blueprint(volunteers_bp)
    app.register_blueprint(geocode_bp)
    app.register_blueprint(routing_bp)
    app.register_blueprint(duplicates_bp)
    app.register_blueprint(account_bp)

    return app


def _register_request_id_hooks(app: Flask) -> None:
    @app.before_request
    def _assign_request_id() -> None:
        incoming = request.headers.get("X-Request-ID", "").strip()
        g.request_id = incoming if incoming else str(uuid.uuid4())

    @app.after_request
    def _attach_request_id_header(response: Response) -> Response:
        response.headers["X-Request-ID"] = get_request_id()
        return response


def _register_error_handlers(app: Flask) -> None:
    @app.errorhandler(APIError)
    def _handle_api_error(exc: APIError) -> tuple[Response, int]:
        return build_error_response(
            code=exc.code,
            message=exc.message,
            status_code=exc.status_code,
            details=exc.details,
        )

    @app.errorhandler(ValidationError)
    def _handle_pydantic_error(exc: ValidationError) -> tuple[Response, int]:
        return build_error_response(
            code="VALIDATION_ERROR",
            message="Request validation failed",
            status_code=400,
            details={"errors": exc.errors(include_context=False)},
        )

    @app.errorhandler(HTTPException)
    def _handle_http_exception(exc: HTTPException) -> Response:
        response = exc.get_response()
        code = exc.name.upper().replace(" ", "_") if exc.name else "HTTP_ERROR"
        payload = {
            "error": {
                "code": code,
                "message": exc.description or "HTTP error",
            },
            "request_id": get_request_id(),
        }
        response.set_data(json.dumps(payload))
        response.content_type = "application/json"
        return response

    @app.errorhandler(Exception)
    def _handle_unexpected_error(exc: Exception) -> tuple[Response, int]:
        app.logger.exception("Unhandled exception: %s", exc)
        return build_error_response(
            code="INTERNAL_ERROR",
            message="An unexpected internal error occurred",
            status_code=500,
        )
