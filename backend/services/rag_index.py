import logging
from pathlib import Path

from langsmith import traceable
from llama_index.core import Document, Settings, StorageContext, VectorStoreIndex, load_index_from_storage

from backend.config import settings
from backend.models import AcademicAsset

logger = logging.getLogger("academic_copilot.rag")


class RagIndexService:
    def __init__(self) -> None:
        self.persist_dir = Path(settings.academic_output_dir) / "llamaindex-store"
        self.persist_dir.mkdir(parents=True, exist_ok=True)

    def _get_embedding_model(self):
        try:
            from llama_index.embeddings.azure_openai import AzureOpenAIEmbedding
        except ImportError as error:
            raise RuntimeError(
                "Missing dependency 'llama-index-embeddings-azure-openai'. "
                "Install it with: pip install llama-index-embeddings-azure-openai"
            ) from error

        return AzureOpenAIEmbedding(
            model=settings.academic_embedding_model,
            deployment_name=settings.academic_embedding_model,
            api_key=settings.azure_openai_api_key,
            azure_endpoint=settings.azure_openai_endpoint,
            api_version="2024-02-01",
        )

    @traceable(name="rag.rebuild_index", run_type="chain")
    def rebuild(self, assets: list[AcademicAsset]) -> dict[str, int]:
        documents: list[Document] = []
        chunk_count = 0
        for asset in assets:
            chunks = asset.chunks or []
            if not chunks and asset.extracted_text:
                chunks = [asset.extracted_text]

            for index, chunk in enumerate(chunks):
                chunk_count += 1
                documents.append(
                    Document(
                        text=chunk,
                        metadata={
                            "path": asset.path,
                            "title": asset.title,
                            "asset_type": asset.type,
                            "chunk_index": index,
                        },
                    )
                )

        logger.info(
            "Building LlamaIndex vector store assets=%s chunks=%s persist_dir=%s",
            len(assets),
            chunk_count,
            self.persist_dir,
        )

        if not documents:
            for child in self.persist_dir.iterdir():
                if child.is_file():
                    child.unlink()
            return {"asset_count": 0, "chunk_count": 0}

        index = VectorStoreIndex.from_documents(
            documents,
            embed_model=self._get_embedding_model(),
            show_progress=True,
        )
        index.storage_context.persist(persist_dir=str(self.persist_dir))
        logger.info("Persisted LlamaIndex vector store chunks=%s", chunk_count)
        return {"asset_count": len(assets), "chunk_count": chunk_count}

    @traceable(name="rag.retrieve", run_type="retriever")
    def retrieve(self, query: str, top_k: int = 6) -> tuple[list[str], list[str]]:
        if not any(self.persist_dir.iterdir()):
            logger.info("Vector store not ready yet; no persisted index found")
            return [], []

        storage_context = StorageContext.from_defaults(persist_dir=str(self.persist_dir))
        Settings.embed_model = self._get_embedding_model()
        index = load_index_from_storage(storage_context)
        retriever = index.as_retriever(similarity_top_k=top_k)
        nodes = retriever.retrieve(query)

        logger.info(
            "Vector retrieval query=%s node_count=%s",
            query[:200],
            len(nodes),
        )

        highlights: list[str] = []
        citations: list[str] = []
        for node in nodes:
            text = node.get_text().strip()
            path = str(node.metadata.get("path", "unknown"))
            logger.info(
                "Retrieved node score=%s path=%s chunk_index=%s",
                getattr(node, "score", None),
                path,
                node.metadata.get("chunk_index"),
            )
            if text:
                highlights.append(text)
            if path not in citations:
                citations.append(path)
        return highlights, citations
