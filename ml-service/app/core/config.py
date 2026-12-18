from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Sarvam AI (https://dashboard.sarvam.ai): one key for chat and document reading
    sarvam_api_key: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_chat_model: str = "sarvam-105b"
    # none | low | medium | high | max. Low keeps chat replies fast; leave empty to use Sarvam's default.
    sarvam_reasoning_effort: str = "low"
    sarvam_max_tokens: int = 4096
    sarvam_chat_timeout_s: float = 25

    # Document AI (async jobs): language hint, and how long to wait for a result
    sarvam_doc_language: str = "en-IN"
    sarvam_doc_timeout_s: float = 50
    sarvam_doc_poll_s: float = 1.5

    max_upload_mb: int = 5


@lru_cache
def get_settings() -> Settings:
    return Settings()
