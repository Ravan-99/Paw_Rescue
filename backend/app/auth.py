"""Supabase JWT authentication and role-based access control decorators."""

from collections.abc import Callable
from dataclasses import dataclass
from functools import wraps
from typing import Any

import jwt
from flask import current_app, g, request
from jwt import PyJWKClient

from app.errors import APIError

_JWKS_CLIENTS: dict[str, PyJWKClient] = {}
_SYMMETRIC_ALGS = {"HS256", "HS384", "HS512"}
_ASYMMETRIC_ALGS = {"RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "EdDSA"}


@dataclass(frozen=True, slots=True)
class AuthUser:
    """Verified user identity extracted from a Supabase JWT."""

    id: str
    role: str
    email: str | None
    claims: dict[str, Any]


def _get_jwk_client(jwks_url: str) -> PyJWKClient:
    client = _JWKS_CLIENTS.get(jwks_url)
    if client is None:
        client = PyJWKClient(jwks_url, cache_keys=True)
        _JWKS_CLIENTS[jwks_url] = client
    return client


def _extract_bearer_token() -> str:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header:
        raise APIError("UNAUTHORIZED", "Missing Authorization header", 401)
    parts = auth_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise APIError("UNAUTHORIZED", "Invalid Authorization header format", 401)
    return parts[1].strip()


def _decode_supabase_jwt(token: str) -> dict[str, Any]:
    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError as exc:
        raise APIError("UNAUTHORIZED", "Invalid authentication token", 401) from exc

    alg = header.get("alg")
    audience = current_app.config.get("SUPABASE_JWT_AUDIENCE") or None
    decode_options = {"verify_aud": bool(audience)}

    if alg in _SYMMETRIC_ALGS:
        secret = current_app.config.get("SUPABASE_JWT_SECRET", "")
        if not secret:
            raise APIError("UNAUTHORIZED", "JWT verification is not configured", 401)
        try:
            return jwt.decode(
                token,
                secret,
                algorithms=[alg],
                audience=audience,
                options=decode_options,
            )
        except jwt.ExpiredSignatureError as exc:
            raise APIError("UNAUTHORIZED", "Authentication token has expired", 401) from exc
        except jwt.InvalidTokenError as exc:
            raise APIError("UNAUTHORIZED", "Invalid authentication token", 401) from exc

    if alg in _ASYMMETRIC_ALGS:
        jwks_url = current_app.config.get("SUPABASE_JWKS_URL", "")
        if not jwks_url:
            raise APIError("UNAUTHORIZED", "JWKS verification is not configured", 401)
        try:
            signing_key = _get_jwk_client(jwks_url).get_signing_key_from_jwt(token)
            return jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                audience=audience,
                options=decode_options,
            )
        except jwt.ExpiredSignatureError as exc:
            raise APIError("UNAUTHORIZED", "Authentication token has expired", 401) from exc
        except jwt.PyJWKClientError as exc:
            raise APIError("UNAUTHORIZED", "Unable to verify token signing key", 401) from exc
        except jwt.InvalidTokenError as exc:
            raise APIError("UNAUTHORIZED", "Invalid authentication token", 401) from exc

    raise APIError("UNAUTHORIZED", "Unsupported token signing algorithm", 401)


def _extract_role(claims: dict[str, Any]) -> str:
    """Extract role from verified JWT claims only (never user_metadata)."""
    app_metadata = claims.get("app_metadata")
    if isinstance(app_metadata, dict):
        app_role = app_metadata.get("role")
        if isinstance(app_role, str) and app_role.strip():
            return app_role.strip()

    top_role = claims.get("role")
    if isinstance(top_role, str) and top_role.strip() and top_role.strip() != "authenticated":
        return top_role.strip()

    return "public_user"


def authenticate_request() -> AuthUser:
    """Verify the Bearer JWT and attach AuthUser to flask.g.current_user."""
    token = _extract_bearer_token()
    claims = _decode_supabase_jwt(token)

    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub.strip():
        raise APIError("UNAUTHORIZED", "Token missing subject claim", 401)

    email = claims.get("email")
    user = AuthUser(
        id=sub.strip(),
        role=_extract_role(claims),
        email=email if isinstance(email, str) else None,
        claims=claims,
    )
    g.current_user = user
    return user


def require_auth[F: Callable[..., Any]](fn: F) -> F:
    """Decorator requiring a valid Supabase Bearer JWT."""

    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        authenticate_request()
        return fn(*args, **kwargs)

    return wrapper  # type: ignore[return-value]


def require_role(*roles: str) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    """Decorator requiring a valid JWT whose verified role is in `roles`."""

    def decorator[F: Callable[..., Any]](fn: F) -> F:
        @wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            user = getattr(g, "current_user", None)
            if user is None:
                user = authenticate_request()
            if user.role not in roles:
                raise APIError("FORBIDDEN", "Insufficient permissions for this resource", 403)
            return fn(*args, **kwargs)

        return wrapper  # type: ignore[return-value]

    return decorator
