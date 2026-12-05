"""Application configuration loaded from environment variables."""

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Pydantic settings for the PawRescue Flask API."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field(default="development")
    debug: bool = Field(default=False)
    testing: bool = Field(default=False)

    cors_origins: str = Field(default="*")
    rate_limit_default: str = Field(default="200 per minute")
    rate_limit_enabled: bool = Field(default=True)

    supabase_url: str = Field(default="")
    supabase_anon_key: str = Field(default="")
    supabase_service_role_key: str = Field(default="")
    supabase_jwt_secret: str = Field(default="")
    supabase_jwks_url: str = Field(default="")
    supabase_jwt_audience: str = Field(default="authenticated")

    ai_enabled: bool = Field(default=False)
    log_level: str = Field(default="INFO")
    nominatim_user_agent: str = Field(default="PawRescue/0.1.0 (contact@pawrescue.org)")

    @property
    def cors_origins_list(self) -> list[str] | str:
        """Return parsed CORS origins list or wildcard."""
        if self.cors_origins.strip() == "*":
            return "*"
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def resolved_jwks_url(self) -> str:
        """Return explicit JWKS URL or derive it from SUPABASE_URL."""
        if self.supabase_jwks_url:
            return self.supabase_jwks_url
        if self.supabase_url:
            return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
        return ""
