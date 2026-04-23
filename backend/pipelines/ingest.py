import csv
import json
from pathlib import Path
from zipfile import BadZipFile

import docx2txt
from openpyxl import load_workbook
from pypdf import PdfReader
from pptx import Presentation
from backend.models import AcademicAsset

PARSER_VERSION = 2
MAX_PDF_CHARS = 300000


def infer_asset_type(file_path: str) -> str:
    ext = Path(file_path).suffix.lower()
    if ext == ".pdf":
        return "paper"
    if ext in {".ppt", ".pptx", ".pptm"}:
        return "slide_deck"
    if ext in {".mp3", ".wav", ".m4a", ".webm"}:
        return "lecture_audio"
    if ext in {".mp4", ".mov", ".mkv"}:
        return "lecture_video"
    if ext in {".png", ".jpg", ".jpeg", ".webp"}:
        return "image"
    if ext in {".md", ".txt", ".docx"}:
        return "notes"
    if ext in {".csv", ".xlsx", ".json"}:
        return "dataset"
    return "unknown"


def _read_text_file(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore")


def _read_csv_file(path: Path) -> str:
    rows: list[str] = []
    with path.open("r", encoding="utf-8", errors="ignore", newline="") as csv_file:
        reader = csv.reader(csv_file)
        for index, row in enumerate(reader):
            rows.append(" | ".join(cell.strip() for cell in row))
            if index >= 50:
                break
    return "\n".join(rows)


def _read_json_file(path: Path) -> str:
    with path.open("r", encoding="utf-8", errors="ignore") as json_file:
        payload = json.load(json_file)
    return json.dumps(payload, ensure_ascii=False, indent=2)


def _read_pdf_file(path: Path, max_chars: int = MAX_PDF_CHARS) -> str:
    reader = PdfReader(str(path))
    pages: list[str] = []
    collected_chars = 0
    for page_number, page in enumerate(reader.pages, start=1):
        page_text = (page.extract_text() or "").strip()
        if not page_text:
            continue

        labeled_page = f"[Page {page_number}]\n{page_text}"
        pages.append(labeled_page)
        collected_chars += len(labeled_page)

        if collected_chars >= max_chars:
            break
    return "\n".join(pages).strip()


def _read_pptx_file(path: Path) -> str:
    presentation = Presentation(str(path))
    slides: list[str] = []
    for slide in presentation.slides:
        parts: list[str] = []
        for shape in slide.shapes:
            text = getattr(shape, "text", "")
            if text:
                parts.append(text)
        if parts:
            slides.append("\n".join(parts))
    return "\n\n".join(slides).strip()


def _read_docx_file(path: Path) -> str:
    return docx2txt.process(str(path)).strip()


def _read_xlsx_file(path: Path) -> str:
    workbook = load_workbook(filename=str(path), read_only=True, data_only=True)
    rows: list[str] = []
    for sheet in workbook.worksheets[:3]:
        rows.append(f"[Sheet] {sheet.title}")
        for index, row in enumerate(sheet.iter_rows(values_only=True)):
            rows.append(" | ".join("" if value is None else str(value) for value in row))
            if index >= 30:
                break
    return "\n".join(rows).strip()


def extract_document_text(path: Path, asset_type: str) -> str:
    suffix = path.suffix.lower()
    try:
        if suffix in {".txt", ".md"}:
            return _read_text_file(path)
        if suffix == ".csv":
            return _read_csv_file(path)
        if suffix == ".json":
            return _read_json_file(path)
        if suffix == ".pdf":
            return _read_pdf_file(path)
        if suffix in {".ppt", ".pptx", ".pptm"}:
            return _read_pptx_file(path)
        if suffix == ".docx":
            return _read_docx_file(path)
        if suffix == ".xlsx":
            return _read_xlsx_file(path)
    except (OSError, ValueError, BadZipFile) as error:
        return f"Unable to parse {path.name}: {error}"

    if asset_type == "lecture_audio":
        return f"Audio file detected: {path.name}. Upload spoken questions through the speech flow for transcription."
    if asset_type == "lecture_video":
        return f"Video file detected: {path.name}. Video OCR and STT are not yet enabled."
    if asset_type == "image":
        return f"Image detected: {path.name}. OCR or vision parsing is not yet enabled."
    return f"Indexed file {path.name}."


def chunk_text(text: str, chunk_size: int = 1200, overlap: int = 150) -> list[str]:
    normalized = " ".join(text.split())
    if not normalized:
        return []

    chunks: list[str] = []
    start = 0
    while start < len(normalized):
        end = min(len(normalized), start + chunk_size)
        chunks.append(normalized[start:end])
        if end == len(normalized):
            break
        start = max(0, end - overlap)
    return chunks


def ingest_academic_corpus() -> list[AcademicAsset]:
    raise RuntimeError("Use CorpusStore.sync() or CorpusStore.load_assets() instead of re-ingesting on each query.")


def detect_language(text: str) -> str:
    lowered = text.lower()
    hindi_markers = {"क्या", "है", "का", "में", "और", "क्यों", "कैसे"}
    if any(marker in text for marker in hindi_markers):
        return "hindi"
    devanagari_count = sum(1 for char in text if "\u0900" <= char <= "\u097F")
    if devanagari_count > 2:
        return "hindi"
    if any(word in lowered for word in {"the", "what", "why", "how", "compare", "explain"}):
        return "english"
    if all(ord(char) < 128 for char in text):
        return "english"
    return "same_as_user"


def retrieve_relevant_chunks(assets: list[AcademicAsset], query: str, top_k: int = 6) -> tuple[list[str], list[str]]:
    query_terms = [term for term in "".join(ch.lower() if ch.isalnum() else " " for ch in query).split() if len(term) > 2]
    import logging
    logger = logging.getLogger("academic_copilot.ingest")
    logger.info("Retrieval query=%s terms=%s asset_count=%s", query, query_terms[:12], len(assets))
    scored_chunks: list[tuple[int, str, str]] = []

    for asset in assets:
        for chunk in asset.chunks or chunk_text(asset.extracted_text or ""):
            lowered_chunk = chunk.lower()
            score = sum(lowered_chunk.count(term) for term in query_terms)
            if score > 0:
                scored_chunks.append((score, asset.path, chunk))

    if not scored_chunks:
        fallback_chunks = [
            (asset.path, (asset.extracted_text or "")[:1200])
            for asset in assets
            if asset.extracted_text
        ][:top_k]
        logger.info(
            "Retrieval fallback used selected_paths=%s",
            [path for path, _ in fallback_chunks],
        )
        return [chunk for _, chunk in fallback_chunks], [path for path, _ in fallback_chunks]

    scored_chunks.sort(key=lambda item: item[0], reverse=True)
    chosen = scored_chunks[:top_k]
    logger.info(
        "Retrieval selected=%s",
        [{"score": score, "path": path} for score, path, _ in chosen],
    )
    return [chunk for _, _, chunk in chosen], [path for _, path, _ in chosen]
