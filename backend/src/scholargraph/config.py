"""Runtime configuration (12-factor: everything comes from env vars)."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Infra
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/scholargraph"
    jwt_secret: str = "dev-insecure-change-me"
    jwt_ttl_minutes: int = 60 * 24
    cors_origins: str = "*"  # comma-separated allow-list
    workers: int = 2  # in-process job workers
    run_worker: bool = True
    admin_emails: str = ""  # comma-separated platform admins (bootstrap; also users.is_admin)
    cron_secret: str = ""  # authorizes POST /jobs/drain (scheduled serverless worker)

    # Models (Gemini by default; any role can be re-pointed)
    gemini_api_key: str = ""
    sg_model_lead: str = "gemini-3.8-flash"
    sg_model_fast: str = "gemini-3.5-flash-lite"
    sg_embed_model: str = "gemini-embedding-001"
    sg_embed_dim: int = 768
    sg_llm_rpm: int = 10  # global request budget per minute (free tier friendly)
    sg_embed_rpm: int = 60

    # Harness limits
    max_turns: int = 12
    max_tool_calls: int = 40
    tool_result_chars: int = 12_000
    max_pdf_mb: int = 25
    max_paper_chars: int = 400_000

    # External APIs
    github_token: str = ""
    semantic_scholar_key: str = ""
    contact_email: str = ""  # optional, for OpenAlex polite pool

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://"):]
        if url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url[len("postgresql://"):]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
