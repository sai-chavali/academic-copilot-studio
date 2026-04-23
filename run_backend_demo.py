from backend.graph.academic_copilot import create_academic_copilot_graph
from backend.models import AcademicQuestion


def main() -> None:
    graph = create_academic_copilot_graph()
    result = graph.invoke(
        {
            "question": AcademicQuestion(
                modality="text",
                text="Compare the uploaded materials and build a master's-level teaching plan.",
                user_role="faculty",
                goal="teach",
            ),
            "trace": [],
        }
    )
    print(result["answer"].answer)
    print(result["trace"])


if __name__ == "__main__":
    main()
