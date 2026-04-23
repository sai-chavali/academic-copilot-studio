import logging

from langsmith import Client, traceable
from langsmith.run_helpers import get_current_run_tree

from backend.config import settings
from backend.models import AcademicAnswer, AcademicQuestion, EvidenceBundle

logger = logging.getLogger("academic_copilot.evaluation")


class EvaluationService:
    def __init__(self) -> None:
        self.client = Client() if settings.langsmith_api_key else None

    @traceable(name="evaluation.log_run", run_type="tool")
    def log_run(
        self, question: AcademicQuestion, evidence: EvidenceBundle, answer: AcademicAnswer
    ) -> dict[str, str]:
        summary = {
            "project": settings.langsmith_project,
            "goal": question.goal,
            "citation_count": str(len(evidence.citations)),
            "answer_length": str(len(answer.answer)),
        }
        current_run = get_current_run_tree()
        if self.client and current_run is not None:
            try:
                self.client.create_feedback(
                    run_id=current_run.id,
                    key="academic_summary",
                    score=1.0,
                    comment=(
                        f"goal={question.goal}, citations={len(evidence.citations)}, "
                        f"answer_length={len(answer.answer)}, language={evidence.query_language}"
                    ),
                )
            except Exception:
                logger.exception("Failed to send LangSmith feedback for run_id=%s", current_run.id)

        return summary
