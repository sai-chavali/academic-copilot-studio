import json
from pathlib import Path
from typing import Any

from backend.config import settings


class IndexStatusService:
    def __init__(self) -> None:
        self.status_path = Path(settings.academic_output_dir) / "index-status.json"
        self.status_path.parent.mkdir(parents=True, exist_ok=True)

    def read(self) -> dict[str, Any]:
        if not self.status_path.exists():
            return {
                "status": "idle",
                "message": "Upload files to start indexing.",
                "ready": False,
                "asset_count": 0,
                "chunk_count": 0,
            }
        return json.loads(self.status_path.read_text(encoding="utf-8"))

    def write(self, status: str, message: str, **extra: Any) -> dict[str, Any]:
        payload: dict[str, Any] = {"status": status, "message": message, "ready": status == "ready"}
        payload.update(extra)
        self.status_path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return payload
