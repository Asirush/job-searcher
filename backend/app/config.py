from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = (
        "postgresql+asyncpg://jobvault:jobvault_local_dev_password@db:5432/jobvault"
    )

    # Host Ollama (never run as a container)
    ollama_base_url: str = "http://host.docker.internal:11434"
    ollama_fast_model: str = "llama3.2:latest"
    ollama_writer_model: str = "qwen2.5:14b"
    ollama_timeout_seconds: float = 180.0

    # Fernet key for encrypting OAuth tokens at rest
    token_encryption_key: str = ""

    # HeadHunter (hh.ru / hh.kz) official OAuth2
    hh_client_id: str = ""
    hh_client_secret: str = ""
    hh_redirect_uri: str = "http://localhost:8000/api/v1/integrations/hh/callback"
    hh_user_agent: str = "JobVault/1.0 (local-self-hosted)"

    frontend_url: str = "http://localhost:3000"


@lru_cache
def get_settings() -> Settings:
    return Settings()
