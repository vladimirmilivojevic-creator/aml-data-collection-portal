"""Application settings, read from environment variables (or a local .env file)."""

from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(url: str) -> str:
    """Turn a plain Postgres URL (as hosting providers give it) into an asyncpg URL.

    Neon, RDS and others hand out ``postgresql://...?sslmode=require&channel_binding=require``.
    SQLAlchemy needs the ``postgresql+asyncpg://`` scheme, and asyncpg expects ``ssl=require``
    instead of libpq's ``sslmode`` / ``channel_binding`` options.
    """
    if url.startswith("postgres://"):
        url = "postgresql://" + url.removeprefix("postgres://")
    if url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url.removeprefix("postgresql://")

    if url.startswith("postgresql+asyncpg://") and "?" in url:
        base, query = url.split("?", 1)
        params = [p for p in query.split("&") if not p.startswith(("sslmode=", "channel_binding="))]
        if "sslmode=require" in query:
            params.append("ssl=require")
        url = base + ("?" + "&".join(params) if params else "")
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # SQLite works out of the box for local development, PostgreSQL in Docker, CI and production.
    database_url: str = "sqlite+aiosqlite:///./aml_portal.db"
    # Serverless functions and tests switch pooling off: each event loop gets its own connections.
    db_pool: bool = True

    jwt_secret: str = "dev-only-secret-change-me-in-production"
    jwt_expire_minutes: int = 8 * 60  # one working day
    bcrypt_rounds: int = 12

    # Browser origins allowed to call the API directly (the hosted UI goes through a same-origin proxy).
    cors_origins: str = "http://localhost:4200"

    auto_create_tables: bool = True  # local convenience; Docker and production run Alembic migrations
    seed_demo_data: bool = True
    demo_mode: bool = True  # enables the "reset demo data" endpoint

    @property
    def async_database_url(self) -> str:
        return normalize_database_url(self.database_url)

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
