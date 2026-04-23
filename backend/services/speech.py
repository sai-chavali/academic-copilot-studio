from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any
from uuid import uuid4

from langsmith import traceable
from langsmith.wrappers import wrap_openai
from openai import AzureOpenAI

from backend.config import settings
from backend.pipelines.ingest import detect_language


class SpeechService:
    def __init__(self) -> None:
        self.transcribe_client = wrap_openai(
            AzureOpenAI(
                api_key=settings.azure_transcribe_api_key,
                api_version="2025-03-01-preview",
                azure_endpoint=settings.azure_transcribe_endpoint,
            )
        )

        self.tts_client = wrap_openai(
            AzureOpenAI(
                api_key=settings.azure_tts_api_key,
                api_version="2025-03-01-preview",
                azure_endpoint=settings.azure_tts_endpoint,
            )
        )

    @traceable(name="speech.transcribe", run_type="llm")
    def transcribe(self, audio_path: str) -> str:
        with Path(audio_path).open("rb") as audio_file:
            result = self.transcribe_client.audio.transcriptions.create(
                file=audio_file,
                model=settings.academic_transcribe_model,
                response_format="json",
            )

        return result.text

    @traceable(name="speech.transcribe_with_metadata", run_type="chain")
    def transcribe_with_metadata(self, audio_path: str) -> dict[str, Any]:
        with Path(audio_path).open("rb") as audio_file:
            result = self.transcribe_client.audio.transcriptions.create(
                file=audio_file,
                model=settings.academic_transcribe_model,
                response_format="json",
            )

        transcript_text = result.text

        return {
            "text": transcript_text,
            "language": detect_language(transcript_text),
            "duration": getattr(result, "duration", None),
        }

    @traceable(name="speech.transcribe_bytes", run_type="chain")
    def transcribe_bytes(self, audio_bytes: bytes, suffix: str = ".webm") -> str:
        with NamedTemporaryFile(delete=False, suffix=suffix) as temp_audio:
            temp_audio.write(audio_bytes)
            temp_path = Path(temp_audio.name)

        try:
            return self.transcribe(str(temp_path))
        finally:
            temp_path.unlink(missing_ok=True)

    @traceable(name="speech.transcribe_bytes_with_metadata", run_type="chain")
    def transcribe_bytes_with_metadata(self, audio_bytes: bytes, suffix: str = ".webm") -> dict[str, Any]:
        with NamedTemporaryFile(delete=False, suffix=suffix) as temp_audio:
            temp_audio.write(audio_bytes)
            temp_path = Path(temp_audio.name)

        try:
            return self.transcribe_with_metadata(str(temp_path))
        finally:
            temp_path.unlink(missing_ok=True)

    @traceable(name="speech.synthesize", run_type="llm")
    def synthesize(self, text: str) -> str:
        output_dir = Path(settings.academic_output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        output_path = output_dir / f"answer-{uuid4().hex}.mp3"

        with self.tts_client.audio.speech.with_streaming_response.create(
            model=settings.academic_tts_model,
            voice=settings.academic_voice,
            input=text[:4096],
        ) as response:
            response.stream_to_file(output_path)

        return str(output_path)
