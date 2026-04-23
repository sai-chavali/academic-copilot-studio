from typing import Any, Literal

from pydantic import BaseModel, Field


AcademicAssetType = Literal[
    "paper",
    "slide_deck",
    "lecture_audio",
    "lecture_video",
    "image",
    "notes",
    "dataset",
    "unknown",
]


class AcademicAsset(BaseModel):
    id: str
    path: str
    type: AcademicAssetType
    title: str
    extracted_text: str | None = None
    chunks: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class AcademicQuestion(BaseModel):
    modality: Literal["text", "audio"]
    text: str | None = None
    audio_path: str | None = None
    language: str | None = None
    user_role: Literal["student", "researcher", "faculty"]
    goal: Literal["understand", "compare", "critique", "revise", "teach", "evaluate", "draft"]


class EvidenceBundle(BaseModel):
    highlights: list[str] = Field(default_factory=list)
    citations: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    open_questions: list[str] = Field(default_factory=list)
    query_language: str = "english"


class AcademicAnswer(BaseModel):
    answer: str
    study_guide: list[str] = Field(default_factory=list)
    citations: list[str] = Field(default_factory=list)
    critique: str | None = None
    speech_file: str | None = None


class AcademicRequest(BaseModel):
    question: AcademicQuestion


class AcademicResponse(BaseModel):
    answer: AcademicAnswer
    trace: list[str]


class AssetListResponse(BaseModel):
    assets: list[AcademicAsset]


class UploadResponse(BaseModel):
    saved_files: list[str]
    status: str
    message: str


class IndexStatusResponse(BaseModel):
    status: Literal["idle", "uploading", "indexing", "ready", "failed"]
    message: str
    ready: bool
    asset_count: int = 0
    chunk_count: int = 0
