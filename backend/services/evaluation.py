from backend.config import settings
from backend.models import AcademicAnswer, AcademicQuestion, EvidenceBundle


class EvaluationService:
    def log_run(
        self, question: AcademicQuestion, evidence: EvidenceBundle, answer: AcademicAnswer
    ) -> dict[str, str]:
        return {
            "project": settings.langsmith_project,
            "goal": question.goal,
            "citation_count": str(len(evidence.citations)),
            "answer_length": str(len(answer.answer)),
        }
