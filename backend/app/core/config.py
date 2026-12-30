"""Environment-driven settings for Digital Duty Monitoring System API using Pydantic Settings."""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Digital Duty Monitoring System API"
    app_version: str = "0.1.0"
    environment: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"

    # Strict explicit CORS list (never wildcard "*" when credentials are allowed)
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Defaults to local SQLite; override with postgresql+psycopg://... in .env for PostgreSQL
    database_url: str = f"sqlite:///{(PROJECT_ROOT / 'database' / 'nexora.db').as_posix()}"

    storage_dir: str = str(PROJECT_ROOT / "storage")
    backup_dir: str = str(PROJECT_ROOT / "backups")

    # Authentication & session security (always set JWT_SECRET_KEY in backend/.env)
    jwt_secret_key: str = ""
    jwt_expire_minutes: int = 480
    auth_cookie_name: str = "nexora_access_token"
    auth_cookie_secure: bool = False  # Set true in HTTPS production
    login_max_attempts: int = 5
    login_lockout_minutes: int = 5

    # Biometric face recognition (YuNet + SFace + Fernet encryption at rest)
    model_dir: str = str(PROJECT_ROOT.parent / "models")
    biometric_encryption_key: str = ""
    face_match_threshold: float = 0.363
    face_match_margin: float = 0.05
    face_require_head_turn: bool = False

    @property
    def resolved_model_dir(self) -> Path:
        raw = Path(self.model_dir)
        if not raw.is_absolute():
            raw = (BACKEND_ROOT / raw).resolve()
        return raw

    @property
    def validated_biometric_key(self) -> str:
        key = self.biometric_encryption_key.strip()
        if not key:
            raise RuntimeError(
                "BIOMETRIC_ENCRYPTION_KEY must be configured in backend/.env before storing face embeddings."
            )
        return key

    @property
    def validated_jwt_secret(self) -> str:
        secret = self.jwt_secret_key.strip()
        if len(secret) < 32:
            raise RuntimeError(
                "JWT_SECRET_KEY must be configured in backend/.env with at least 32 characters."
            )
        return secret

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [item.strip() for item in self.cors_origins.split(",") if item.strip()]
        if self.environment.lower() == "production" and "*" in origins:
            raise ValueError("Wildcard CORS origin '*' is not permitted in production.")
        return origins

    @property
    def resolved_database_url(self) -> str:
        """Resolve relative SQLite paths and normalize Render/cloud postgres URLs to psycopg v3."""
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        if url.startswith("sqlite:///"):
            raw_path = url[len("sqlite:///") :]
            if raw_path and raw_path != ":memory:" and not Path(raw_path).is_absolute():
                abs_path = (BACKEND_ROOT / raw_path).resolve()
                abs_path.parent.mkdir(parents=True, exist_ok=True)
                return f"sqlite:///{abs_path.as_posix()}"
        return url


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
