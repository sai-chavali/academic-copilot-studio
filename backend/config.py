import os

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    azure_openai_api_key: str = Field(default="", alias="AZURE_OPENAI_KEY")
    azure_openai_endpoint: str = Field(default="", alias="AZURE_OPENAI_ENDPOINT")
    azure_openai_api_version: str = Field(default="2024-12-01-preview", alias="AZURE_OPENAI_API_VERSION")
    azure_transcribe_api_key: str = Field(default="", alias="AZURE_TRANSCRIBE_KEY")
    azure_transcribe_endpoint: str = Field(default="", alias="AZURE_TRANSCRIBE_ENDPOINT")
    azure_tts_api_key: str = Field(default="", alias="AZURE_TTS_KEY")
    azure_tts_endpoint: str = Field(default="", alias="AZURE_TTS_ENDPOINT")
    azure_openai_audio_api_version: str = Field(
        default="2025-04-01-preview", alias="AZURE_OPENAI_AUDIO_API_VERSION"
    )
    langsmith_api_key: str = Field(default="", alias="LANGSMITH_API_KEY")
    langsmith_tracing: bool = Field(default=True, alias="LANGSMITH_TRACING")
    langsmith_project: str = Field(default="academic-copilot-studio", alias="LANGSMITH_PROJECT")
    academic_model: str = Field(default="gpt-4.1", alias="ACADEMIC_MODEL")
    academic_embedding_model: str = Field(
        default="text-embedding-3-large", alias="ACADEMIC_EMBEDDING_MODEL"
    )
    academic_transcribe_model: str = Field(
        default="gpt-4o-mini-transcribe", alias="ACADEMIC_TRANSCRIBE_MODEL"
    )
    academic_tts_model: str = Field(default="gpt-4o-mini-tts", alias="ACADEMIC_TTS_MODEL")
    academic_voice: str = Field(default="alloy", alias="ACADEMIC_VOICE")
    academic_data_dir: str = Field(default="./data", alias="ACADEMIC_DATA_DIR")
    academic_output_dir: str = Field(default="./outputs", alias="ACADEMIC_OUTPUT_DIR")
    crewai_service_url: str = Field(default="http://127.0.0.1:8010", alias="CREWAI_SERVICE_URL")
    cors_origins: str = Field(
        default="http://127.0.0.1:5173,http://localhost:5173", alias="CORS_ORIGINS"
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()


def _configure_runtime_environment() -> None:
    # LangChain/LangGraph tracing reads these from process environment.
    if settings.langsmith_api_key:
        os.environ["LANGSMITH_API_KEY"] = settings.langsmith_api_key
    os.environ["LANGSMITH_TRACING"] = str(settings.langsmith_tracing).lower()
    os.environ["LANGSMITH_PROJECT"] = settings.langsmith_project

    # Keep the legacy flag in sync for libraries that still check it.
    os.environ["LANGCHAIN_TRACING_V2"] = str(settings.langsmith_tracing).lower()


_configure_runtime_environment()
