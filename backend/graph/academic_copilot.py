import logging
import operator
from typing import TypedDict

from backend.config import settings
from langsmith import traceable
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import AzureChatOpenAI
from langgraph.graph import END, START, StateGraph
from typing_extensions import Annotated

from backend.models import AcademicAnswer, AcademicAsset, AcademicQuestion, EvidenceBundle
from backend.pipelines.ingest import detect_language
from backend.services.corpus_store import CorpusStore
from backend.services.crew import CrewAIService
from backend.services.evaluation import EvaluationService
from backend.services.rag_index import RagIndexService
from backend.services.speech import SpeechService

logger = logging.getLogger("academic_copilot.graph")


class AcademicGraphState(TypedDict, total=False):
    request_id: str
    question: AcademicQuestion
    normalized_question: str
    assets: list[AcademicAsset]
    evidence: EvidenceBundle
    answer: AcademicAnswer
    trace: Annotated[list[str], operator.add]


speech_service = SpeechService()
corpus_store = CorpusStore()
crew_service = CrewAIService()
evaluation_service = EvaluationService()
rag_index_service = RagIndexService()


def _get_model() -> AzureChatOpenAI:
    return AzureChatOpenAI(
        azure_endpoint=settings.azure_openai_endpoint,
        api_key=settings.azure_openai_api_key,
        api_version=settings.azure_openai_api_version,
        deployment_name=settings.academic_model,
    )


@traceable(name="normalize_question", run_type="chain")
def normalize_question(state: AcademicGraphState) -> AcademicGraphState:
    question = state["question"]
    normalized = (
        speech_service.transcribe(question.audio_path)
        if question.modality == "audio" and question.audio_path
        else (question.text or "")
    )
    logger.info(
        "Normalized question modality=%s language_hint=%s text_preview=%s",
        question.modality,
        question.language,
        normalized[:200],
    )
    return {"normalized_question": normalized, "trace": [f"normalized:{question.modality}"]}


@traceable(name="collect_assets", run_type="chain")
def collect_assets(_: AcademicGraphState) -> AcademicGraphState:
    assets = corpus_store.load_assets()
    logger.info("Collected assets from persisted corpus store count=%s", len(assets))
    return {"assets": assets, "trace": [f"assets:{len(assets)}"]}


@traceable(name="assemble_evidence", run_type="retriever")
def assemble_evidence(state: AcademicGraphState) -> AcademicGraphState:
    normalized_question = state.get("normalized_question", "")
    highlights, citations = rag_index_service.retrieve(normalized_question)
    query_language = state["question"].language or detect_language(normalized_question)
    logger.info(
        "Evidence assembled query_language=%s citations=%s highlight_count=%s",
        query_language,
        citations,
        len(highlights),
    )
    evidence = EvidenceBundle(
        highlights=highlights,
        citations=citations,
        open_questions=[
            "Which assumption is still weakly supported?",
            "Which source should be examined more carefully before teaching this answer?",
        ],
        query_language=query_language,
    )
    return {"evidence": evidence, "trace": ["evidence:assembled"]}


@traceable(name="reason_and_draft", run_type="chain")
def reason_and_draft(state: AcademicGraphState) -> AcademicGraphState:
    question = state["question"]
    evidence = state["evidence"]
    is_voice_query = question.modality == "audio"
    is_student = question.user_role == "student"
    role_guidance = {
        "student": (
            "Answer like a helpful teacher explaining only what is supported by the uploaded materials. "
            "Do not mention citations, source paths, or research apparatus unless explicitly asked. "
            "Prefer phrases like 'According to this document' or 'Based on the uploaded material'."
        ),
        "faculty": (
            "Answer like a faculty copilot. Keep the explanation practical for teaching, course planning, "
            "evaluation, and instructional decisions while staying grounded in the uploaded materials."
        ),
        "researcher": (
            "Answer like a research copilot. Highlight evidence, comparisons, uncertainty, and citation-aware "
            "reasoning grounded in the uploaded materials."
        ),
    }[question.user_role]
    logger.info(
        "Drafting answer modality=%s language=%s citation_count=%s",
        question.modality,
        evidence.query_language,
        len(evidence.citations),
    )
    critique = crew_service.review(
        question=state.get("normalized_question", ""),
        evidence=evidence.highlights,
        task_type="grading"
        if question.goal == "evaluate"
        else "paper_review"
        if question.goal == "critique"
        else "methodology_critique",
    )

    model = _get_model()
    response = model.invoke(
        [
            SystemMessage(
                content=(
                    "You are an academic multimodal copilot for faculty, researchers, and students. "
                    "Use only the supplied evidence from the user's uploaded documents. "
                    "Do not rely on outside knowledge unless explicitly stating it is missing from the provided materials. "
                    "If the evidence is insufficient, say so plainly instead of inventing facts. "
                    "Respond in the same language as the user's question. "
                    "Favor synthesis, critique, pedagogy, evidence awareness, and uncertainty. "
                    "If the user came through speech, answer in a concise, natural, spoken style. "
                    "Keep it clear, direct, and easier to listen to than to read. "
                    "For voice answers, avoid long lists, avoid excessive detail, and prefer a short explanation with one or two key takeaways. "
                    "For text answers, you can be more structured and detailed. "
                    f"{role_guidance}"
                )
            ),
            HumanMessage(
                content=str(
                    {
                        "input_mode": question.modality,
                        "role": question.user_role,
                        "goal": question.goal,
                        "question": state.get("normalized_question", ""),
                        "evidence": evidence.model_dump(),
                        "critique": critique,
                        "required_answer_language": evidence.query_language,
                        "response_style": "spoken concise answer" if is_voice_query else "written academic answer",
                    }
                )
            ),
        ],
        config={
            "run_name": "academic_answer_llm",
            "tags": [
                "academic-copilot",
                "answer-drafting",
                f"goal:{question.goal}",
                f"modality:{question.modality}",
            ],
            "metadata": {
                "request_id": state.get("request_id"),
                "goal": question.goal,
                "user_role": question.user_role,
                "input_modality": question.modality,
                "query_language": evidence.query_language,
                "citation_count": len(evidence.citations),
                "highlight_count": len(evidence.highlights),
                "voice_response": is_voice_query,
                "deployment_name": settings.academic_model,
            },
        },
    )
    content = response.content if isinstance(response.content, str) else str(response.content)
    answer = AcademicAnswer(
        answer=content,
        study_guide=[]
        if is_student
        else [
            "Summarize the core claim in one paragraph.",
            "List the method assumptions.",
            "Explain one weakness and one extension.",
        ],
        citations=[] if is_student else evidence.citations,
        critique=None if is_student else critique,
    )
    return {"answer": answer, "trace": ["answer:drafted"]}


@traceable(name="render_speech", run_type="tool")
def render_speech(state: AcademicGraphState) -> AcademicGraphState:
    answer = state["answer"]
    speech_file = speech_service.synthesize(answer.answer)
    return {"answer": answer.model_copy(update={"speech_file": speech_file}), "trace": ["speech:rendered"]}


@traceable(name="evaluate", run_type="chain")
def evaluate(state: AcademicGraphState) -> AcademicGraphState:
    evaluation_service.log_run(state["question"], state["evidence"], state["answer"])
    return {"trace": ["langsmith:logged"]}


def create_academic_copilot_graph():
    graph = StateGraph(AcademicGraphState)
    graph.add_node("normalize_question", normalize_question)
    graph.add_node("collect_assets", collect_assets)
    graph.add_node("assemble_evidence", assemble_evidence)
    graph.add_node("reason_and_draft", reason_and_draft)
    graph.add_node("render_speech", render_speech)
    graph.add_node("evaluate", evaluate)
    graph.add_edge(START, "normalize_question")
    graph.add_edge("normalize_question", "collect_assets")
    graph.add_edge("collect_assets", "assemble_evidence")
    graph.add_edge("assemble_evidence", "reason_and_draft")
    graph.add_edge("reason_and_draft", "render_speech")
    graph.add_edge("render_speech", "evaluate")
    graph.add_edge("evaluate", END)
    return graph.compile()
