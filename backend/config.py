import os
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent

class Settings(BaseSettings):
    groq_api_key: str = ""
    groq_api_url: str = "https://api.groq.com/openai/v1/chat/completions"
    groq_model: str = "llama-3.3-70b-versatile"
    groq_timeout_seconds: float = 60.0
    individual_ai_timeout_seconds: float = 75.0
    groq_max_retries: int = 3
    groq_retry_backoff_seconds: float = 2.0
    sqlite_file_name: str = "edueval_data.sqlite3"
    backend_public_url: str = "http://localhost:8000"

    @property
    def excel_path(self) -> Path:
        local = BASE_DIR / "suivi_sections_1.xlsx"
        if local.exists():
            return local
        parent = BASE_DIR.parent / "suivi_sections_1.xlsx"
        if parent.exists():
            return parent
        raise FileNotFoundError(
            f"Fichier Excel introuvable.\n"
            f"Cherché dans :\n  {local}\n  {parent}"
        )

    @property
    def sqlite_path(self) -> Path:
        return BASE_DIR / "data" / self.sqlite_file_name

    @property
    def uploads_path(self) -> Path:
        return BASE_DIR / "data" / "uploads"

    app_name: str = "EduEval MVP"
    debug: bool = True

    @field_validator("debug", mode="before")
    @classmethod
    def _normalize_debug(cls, value):
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in {"release", "prod", "production"}:
                return False
            if normalized in {"debug", "dev", "development"}:
                return True
        return value

    @field_validator("groq_api_key", mode="before")
    @classmethod
    def _normalize_groq_api_key(cls, value):
        if isinstance(value, str) and value.strip():
            return value
        legacy_value = os.getenv("OLLAMA_API_KEY", "")
        return legacy_value.strip() if isinstance(legacy_value, str) else legacy_value

    class Config:
        env_file = ".env"

settings = Settings()
