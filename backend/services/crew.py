from langsmith import traceable


class CrewAIService:
    @traceable(name="crew.review", run_type="tool")
    def review(self, question: str, evidence: list[str], task_type: str) -> str:
        return (
            "CrewAI review placeholder. "
            f"Task type: {task_type}. Evidence count: {len(evidence)}. "
            f"Question: {question}"
        )
