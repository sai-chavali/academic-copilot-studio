import logging
from pathlib import Path
from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from langsmith import traceable, tracing_context

from backend.config import settings
from backend.graph.academic_copilot import create_academic_copilot_graph
from backend.models import (
    AcademicRequest,
    AcademicResponse,
    AssetListResponse,
    IndexStatusResponse,
    UploadResponse,
)
from backend.services.corpus_store import CorpusStore
from backend.services.history import ConversationHistoryService
from backend.services.index_status import IndexStatusService
from backend.services.rag_index import RagIndexService
from backend.services.speech import SpeechService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)

logging.getLogger("academic_copilot.api").info(
    "LangSmith tracing enabled=%s project=%s",
    settings.langsmith_tracing,
    settings.langsmith_project,
)


app = FastAPI(
    title="Academic Copilot Studio API",
    description="Python backend for a multimodal academic copilot using LangChain, LangGraph, LlamaIndex, LangSmith, and CrewAI.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

graph = create_academic_copilot_graph()
data_dir = Path(settings.academic_data_dir)
output_dir = Path(settings.academic_output_dir)
data_dir.mkdir(parents=True, exist_ok=True)
output_dir.mkdir(parents=True, exist_ok=True)
app.mount("/outputs", StaticFiles(directory=output_dir), name="outputs")
speech_service = SpeechService()
history_service = ConversationHistoryService()
corpus_store = CorpusStore()
index_status_service = IndexStatusService()
rag_index_service = RagIndexService()


@traceable(name="sync_and_rebuild_index", run_type="chain")
def sync_and_rebuild_index() -> None:
    try:
        with tracing_context(enabled=settings.langsmith_tracing):
            index_status_service.write(
                "indexing",
                "Upload complete. LlamaIndex is chunking, embedding, and storing your materials now.",
            )
            assets = corpus_store.sync()
            summary = rag_index_service.rebuild(assets)
            index_status_service.write(
                "ready",
                "Your uploaded materials are indexed and ready for querying.",
                asset_count=summary["asset_count"],
                chunk_count=summary["chunk_count"],
            )
    except Exception as error:
        logging.getLogger("academic_copilot.api").exception("Index rebuild failed")
        index_status_service.write(
            "failed",
            f"Indexing failed: {error}",
        )


@app.get("/")
def root() -> dict[str, object]:
    return {
        "name": "Academic Copilot Studio API",
        "frontend_dev_url": "http://127.0.0.1:5173",
        "endpoints": [
            "/health",
            "/academic/assets",
            "/academic/assets/{asset_id}/download",
            "/academic/upload",
            "/academic/sync",
            "/academic/index-status",
            "/academic/query",
            "/ws/speech",
            "/outputs",
        ],
    }


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/academic/assets", response_model=AssetListResponse)
def list_assets() -> AssetListResponse:
    assets = corpus_store.sync()
    if not assets:
        index_status_service.write(
            "idle",
            "No uploaded materials are currently available.",
            asset_count=0,
            chunk_count=0,
        )
    return AssetListResponse(assets=assets)


@app.get("/academic/assets/{asset_id}/download")
def download_asset(asset_id: str) -> FileResponse:
    assets = corpus_store.sync()
    asset = next((item for item in assets if item.id == asset_id), None)
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found.")

    file_path = Path(asset.path)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Asset file is no longer available.")

    return FileResponse(path=file_path, filename=file_path.name, media_type="application/octet-stream")


@app.post("/academic/upload", response_model=UploadResponse)
async def upload_assets(background_tasks: BackgroundTasks, files: list[UploadFile] = File(...)) -> UploadResponse:
    saved_files: list[str] = []
    index_status_service.write("uploading", "Upload in progress. Your files are being saved now.")
    for upload in files:
        safe_name = Path(upload.filename or f"upload-{uuid4().hex}").name
        target = data_dir / safe_name
        content = await upload.read()
        target.write_bytes(content)
        saved_files.append(str(target))
    background_tasks.add_task(sync_and_rebuild_index)
    return UploadResponse(
        saved_files=saved_files,
        status="indexing",
        message="Upload complete. Indexing is in progress. You will be notified here when querying is ready.",
    )


@app.post("/academic/sync", response_model=AssetListResponse)
def sync_assets(background_tasks: BackgroundTasks) -> AssetListResponse:
    index_status_service.write(
        "indexing",
        "Manual sync started. LlamaIndex is rebuilding the vector store.",
    )
    background_tasks.add_task(sync_and_rebuild_index)
    return AssetListResponse(assets=corpus_store.load_assets())


@app.get("/academic/index-status", response_model=IndexStatusResponse)
def get_index_status() -> IndexStatusResponse:
    return IndexStatusResponse.model_validate(index_status_service.read())


@app.post("/academic/query", response_model=AcademicResponse)
def academic_query(request: AcademicRequest) -> AcademicResponse:
    index_status = index_status_service.read()
    if not index_status.get("ready"):
        raise HTTPException(status_code=409, detail=index_status.get("message", "Index is not ready yet."))
    request_id = uuid4().hex
    tags = [
        "academic-copilot",
        "api",
        "query",
        f"goal:{request.question.goal}",
        f"modality:{request.question.modality}",
        f"user_role:{request.question.user_role}",
    ]
    metadata = {
        "request_id": request_id,
        "goal": request.question.goal,
        "modality": request.question.modality,
        "user_role": request.question.user_role,
        "language": request.question.language,
        "has_audio": bool(request.question.audio_path),
        "question_preview": (request.question.text or "")[:200],
    }
    with tracing_context(enabled=settings.langsmith_tracing):
        result = graph.invoke(
            {"request_id": request_id, "question": request.question, "trace": []},
            config={"run_name": "academic_query", "tags": tags, "metadata": metadata},
        )
    response = AcademicResponse(answer=result["answer"], trace=result["trace"])
    history_service.append(
        {
            "request_id": request_id,
            "input_mode": request.question.modality,
            "question": request.question.text,
            "audio_path": request.question.audio_path,
            "user_role": request.question.user_role,
            "goal": request.question.goal,
            "answer": response.answer.answer,
            "citations": response.answer.citations,
            "trace": response.trace,
        }
    )
    return response


@app.websocket("/ws/speech")
async def speech_socket(websocket: WebSocket) -> None:
    await websocket.accept()
    buffer = bytearray()
    request_id = uuid4().hex

    await websocket.send_json(
        {
            "type": "ready",
            "message": "Send binary audio chunks and then send 'stop'. Raw audio will not be stored.",
        }
    )

    try:
        while True:
            message = await websocket.receive()
            if message.get("bytes") is not None:
                buffer.extend(message["bytes"])
                await websocket.send_json({"type": "progress", "bytes_received": len(buffer)})
                continue

            if message.get("text") == "stop":
                with tracing_context(enabled=settings.langsmith_tracing):
                    transcript_result = speech_service.transcribe_bytes_with_metadata(
                        bytes(buffer),
                        langsmith_extra={
                            "name": "speech_socket_transcription",
                            "metadata": {
                                "request_id": request_id,
                                "bytes_received": len(buffer),
                                "transport": "websocket",
                            },
                            "tags": ["academic-copilot", "speech", "websocket"],
                        },
                    )
                await websocket.send_json(
                    {
                        "type": "complete",
                        "transcript": transcript_result["text"],
                        "language": transcript_result.get("language"),
                    }
                )
                await websocket.close()
                break

    except WebSocketDisconnect:
        return
