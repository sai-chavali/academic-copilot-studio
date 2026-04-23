import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.config import settings


class ConversationHistoryService:
    def __init__(self) -> None:
        self.history_path = Path(settings.academic_output_dir) / "conversation-history.jsonl"
        self.history_path.parent.mkdir(parents=True, exist_ok=True)

    def append(self, record: dict[str, Any]) -> None:
        payload = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            **record,
        }
        with self.history_path.open("a", encoding="utf-8") as history_file:
            history_file.write(json.dumps(payload, ensure_ascii=False) + "\n")
