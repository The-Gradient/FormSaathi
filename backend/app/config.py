from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    redis_url: str = "redis://localhost:6379/0"
    # Other websites allowed to call this API. Not needed when nginx serves both together.
    allowed_origins: Annotated[list[str], NoDecode] = []
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # Set to true only behind our nginx, which overwrites X-Real-IP with the visitor's address.
    trust_proxy: bool = False

    llm_provider: Literal["gemini", "anthropic"] = "gemini"
    llm_model: str = "gemini-helium"
    llm_api_key: SecretStr = SecretStr("")
    # The first is for one agent step, the second for reading a whole notification.
    llm_timeout_seconds: float = Field(default=75, gt=0)
    llm_read_timeout_seconds: float = Field(default=180, gt=0)
    llm_max_tokens: int = Field(default=16_000, ge=1_000)
    # US dollars per million tokens. Used for the daily spending cap, so keep them current.
    llm_input_price: float = Field(default=1.5, ge=0)
    llm_output_price: float = Field(default=7.5, ge=0)
    daily_spend_cap_usd: float = Field(default=5.0, ge=0)

    max_pdf_mb: int = Field(default=25, ge=1)
    max_pdf_pages: int = Field(default=150, ge=1)
    # Folder with eng.traineddata and hin.traineddata, used to read scanned pages.
    tessdata_dir: Path = Path("tessdata")
    ocr_max_pages: int = Field(default=60, ge=1)
    ocr_threads: int = Field(default=2, ge=1, le=16)
    pdfs_per_day: int = Field(default=5, ge=1)
    agent_runs_per_day: int = Field(default=20, ge=1)
    retention_days: int = Field(default=7, ge=1)

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            value = [origin.strip().rstrip("/") for origin in value.split(",") if origin.strip()]
        if isinstance(value, list) and "*" in value:
            raise ValueError("ALLOWED_ORIGINS must list exact origins, not *")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
