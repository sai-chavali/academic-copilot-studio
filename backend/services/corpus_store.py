import json
import logging
from pathlib import Path

from langsmith import traceable

from backend.config import settings
from backend.models import AcademicAsset
from backend.pipelines.ingest import PARSER_VERSION, chunk_text, extract_document_text, infer_asset_type

logger = logging.getLogger("academic_copilot.corpus")


class CorpusStore:
    def __init__(self) -> None:
        self.data_dir = Path(settings.academic_data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.store_path = Path(settings.academic_output_dir) / "corpus-store.json"
        self.store_path.parent.mkdir(parents=True, exist_ok=True)

    @traceable(name="corpus.load_assets", run_type="tool")
    def load_assets(self) -> list[AcademicAsset]:
        if not self.store_path.exists():
            logger.info("Corpus store missing, returning empty asset list")
            return []

        payload = json.loads(self.store_path.read_text(encoding="utf-8"))
        assets = [AcademicAsset.model_validate(item) for item in payload.get("assets", [])]
        logger.info("Loaded corpus store assets=%s", len(assets))
        return assets

    def save_assets(self, assets: list[AcademicAsset]) -> None:
        self.store_path.write_text(
            json.dumps({"assets": [asset.model_dump() for asset in assets]}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    @traceable(name="corpus.sync", run_type="chain")
    def sync(self) -> list[AcademicAsset]:
        existing = {asset.path: asset for asset in self.load_assets()}
        fresh_assets: list[AcademicAsset] = []

        for path in sorted(item for item in self.data_dir.iterdir() if item.is_file()):
            stat = path.stat()
            asset_type = infer_asset_type(path.name)
            signature = {"mtime_ns": stat.st_mtime_ns, "size": stat.st_size}
            cached = existing.get(str(path))

            if (
                cached
                and cached.metadata.get("mtime_ns") == signature["mtime_ns"]
                and cached.metadata.get("size") == signature["size"]
                and cached.metadata.get("parser_version") == PARSER_VERSION
            ):
                fresh_assets.append(cached)
                continue

            extracted_text = extract_document_text(path, asset_type)
            chunks = chunk_text(extracted_text)
            asset = AcademicAsset(
                id=path.name,
                path=str(path),
                type=asset_type,
                title=path.name,
                extracted_text=extracted_text,
                chunks=chunks,
                metadata={
                    "source": str(path),
                    "asset_type": asset_type,
                    "chunk_count": len(chunks),
                    "mtime_ns": signature["mtime_ns"],
                    "size": signature["size"],
                    "parser_version": PARSER_VERSION,
                },
            )
            logger.info(
                "Synced asset title=%s type=%s chars=%s chunks=%s",
                path.name,
                asset_type,
                len(extracted_text),
                len(chunks),
            )
            fresh_assets.append(asset)

        self.save_assets(fresh_assets)
        logger.info("Corpus sync complete assets=%s", len(fresh_assets))
        return fresh_assets
