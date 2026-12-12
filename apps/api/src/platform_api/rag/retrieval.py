"""Workspace-authorized hybrid retrieval over existing Qdrant and PostgreSQL indexes."""

from collections.abc import Awaitable, Callable, Sequence
from typing import Literal, cast
from uuid import UUID

from llama_index.core.callbacks import CallbackManager
from llama_index.core.retrievers import BaseRetriever
from llama_index.core.schema import NodeWithScore, QueryBundle, TextNode
from platform_shared import get_settings
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.workspace_context import WorkspaceContext
from ..models.storage import StorageObject
from ..models.vector import IndexedChunk, IndexedDocument, KnowledgeBase
from ..vector.access import document_access_filter
from ..vector.engine import QdrantIndex, VectorOperationError
from ..vector.usage import (
    embed_with_quota,
    embedding_configuration,
    embedding_provider_is_authorized,
)
from .reranking import rerank_hybrid_candidates

EmbeddingCall = Callable[
    [AsyncSession, KnowledgeBase, list[str]],
    Awaitable[list[list[float]]],
]
RetrievalStrategy = Literal["semantic", "keyword", "hybrid"]
_RRF_CONSTANT = 60


async def _embed_knowledge_base_query(
    session: AsyncSession, knowledge_base: KnowledgeBase, texts: list[str]
) -> list[list[float]]:
    return await embed_with_quota(session, embedding_configuration(knowledge_base), texts)


def reciprocal_rank_fusion(rankings: dict[UUID, dict[str, int]]) -> dict[UUID, float]:
    return {
        chunk_id: sum(1 / (_RRF_CONSTANT + rank) for rank in channel_ranks.values())
        for chunk_id, channel_ranks in rankings.items()
    }


class WorkspaceHybridRetriever(BaseRetriever):
    """Fuse authorized semantic and keyword candidates into provenance-bearing nodes."""

    def __init__(
        self,
        session: AsyncSession,
        context: WorkspaceContext,
        knowledge_bases: Sequence[KnowledgeBase],
        *,
        strategy: RetrievalStrategy,
        top_k: int,
        semantic_min_score: float | None = None,
        index: QdrantIndex | None = None,
        embedder: EmbeddingCall | None = None,
    ) -> None:
        # LlamaIndex leaves callback manager object-map types partially Unknown.
        super().__init__(  # pyright: ignore[reportUnknownMemberType]
            callback_manager=CallbackManager([]),
            verbose=False,
        )
        if not knowledge_bases:
            raise ValueError("knowledge_bases_required")
        if any(kb.workspace_id != context.workspace.id for kb in knowledge_bases):
            raise ValueError("knowledge_base_workspace_mismatch")
        if not 1 <= top_k <= 50:
            raise ValueError("invalid_top_k")
        if semantic_min_score is not None and not 0 <= semantic_min_score <= 1:
            raise ValueError("invalid_semantic_min_score")
        self._session = session
        self._context = context
        self._knowledge_bases = tuple(knowledge_bases)
        self._strategy = strategy
        self._top_k = top_k
        self._semantic_min_score = semantic_min_score
        self._index = index or QdrantIndex()
        self._embedder = embedder or _embed_knowledge_base_query

    def _retrieve(self, query_bundle: QueryBundle) -> list[NodeWithScore]:
        raise NotImplementedError("Use the asynchronous aretrieve interface")

    async def _aretrieve(self, query_bundle: QueryBundle) -> list[NodeWithScore]:
        query = query_bundle.query_str.strip()
        if not query:
            raise ValueError("empty_query")

        rankings: dict[UUID, dict[str, int]] = {}
        for kb in self._knowledge_bases:
            if self._strategy in {"semantic", "hybrid"}:
                await self._collect_semantic(query, kb, rankings)
            if self._strategy in {"keyword", "hybrid"}:
                await self._collect_keyword(query, kb, rankings)
        if not rankings:
            return []

        chunks = await self._load_authorized_chunks(set(rankings))
        scores = reciprocal_rank_fusion(rankings)
        knowledge_bases = {kb.id: kb for kb in self._knowledge_bases}
        documents = await self._load_authorized_documents({chunk.document_id for chunk in chunks})

        ranked_nodes: list[tuple[float, TextNode]] = []
        for chunk in chunks:
            document = documents.get(chunk.document_id)
            if document is None:
                continue
            score = scores.get(chunk.id)
            kb = knowledge_bases.get(document.knowledge_base_id)
            if score is None or kb is None:
                continue
            channels = sorted(
                {channel.rsplit(":", maxsplit=1)[-1] for channel in rankings[chunk.id]}
            )
            node = TextNode(
                id_=str(chunk.id),
                text=chunk.text,
                metadata={
                    "workspace_id": str(self._context.workspace.id),
                    "knowledge_base_id": str(kb.id),
                    "document_id": str(document.id),
                    "storage_object_id": str(document.storage_object_id),
                    "chunk_id": str(chunk.id),
                    "version": chunk.version,
                    "ordinal": chunk.ordinal,
                    "source_start": chunk.source_start,
                    "source_end": chunk.source_end,
                    "content_hash": chunk.content_hash,
                    "retrieval_channels": channels,
                },
            )
            ranked_nodes.append((score, node))

        if self._strategy == "hybrid":
            ranked_nodes = rerank_hybrid_candidates(query, ranked_nodes)
        else:
            ranked_nodes.sort(key=lambda result: (-result[0], result[1].node_id))
        return [
            NodeWithScore(node=node, score=score) for score, node in ranked_nodes[: self._top_k]
        ]

    async def _collect_semantic(
        self,
        query: str,
        kb: KnowledgeBase,
        rankings: dict[UUID, dict[str, int]],
    ) -> None:
        settings = get_settings()
        if not embedding_provider_is_authorized(
            kb.provider,
            settings.embedding_ollama_url,
            kb.external_embedding_authorized,
        ):
            raise VectorOperationError("external_embedding_not_authorized")
        vectors = await self._embedder(self._session, kb, [query])
        if len(vectors) != 1:
            raise VectorOperationError("query_embedding_count_mismatch")
        result = await self._index.search(
            kb.collection,
            vectors[0],
            self._context.workspace.id,
            self._top_k,
            user_id=self._context.membership.user_id if self._context.membership else None,
            allow_all_documents="members.update" in self._context.permissions,
        )
        raw_hits = result.get("result")
        if not isinstance(raw_hits, list):
            raise VectorOperationError("vector_search_response_invalid")
        hit_values = cast(list[object], raw_hits)
        rank = 0
        for raw_hit in hit_values:
            if not isinstance(raw_hit, dict):
                continue
            hit = cast(dict[str, object], raw_hit)
            point_id = hit.get("id")
            score = hit.get("score")
            if not isinstance(point_id, str) or not isinstance(score, (int, float)):
                continue
            minimum_score = (
                self._semantic_min_score
                if self._semantic_min_score is not None
                else kb.semantic_similarity_threshold
            )
            if score < minimum_score:
                continue
            try:
                chunk_id = UUID(point_id)
            except ValueError:
                continue
            rank += 1
            rankings.setdefault(chunk_id, {})[f"{kb.id}:semantic"] = rank

    async def _collect_keyword(
        self,
        query: str,
        kb: KnowledgeBase,
        rankings: dict[UUID, dict[str, int]],
    ) -> None:
        parsed_query = func.websearch_to_tsquery("simple", query)
        rank = func.ts_rank(IndexedChunk.search_vector, parsed_query)
        statement = (
            select(IndexedChunk.id)
            .join(IndexedDocument, IndexedDocument.id == IndexedChunk.document_id)
            .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
            .where(
                IndexedChunk.workspace_id == self._context.workspace.id,
                IndexedDocument.workspace_id == self._context.workspace.id,
                IndexedDocument.knowledge_base_id == kb.id,
                IndexedDocument.status == "completed",
                IndexedChunk.version == IndexedDocument.version,
                IndexedChunk.search_vector.op("@@")(parsed_query),
                StorageObject.workspace_id == self._context.workspace.id,
                StorageObject.deleted_at.is_(None),
                document_access_filter(self._context.workspace.id, self._context),
            )
            .order_by(rank.desc(), IndexedChunk.id)
            .limit(self._top_k)
        )
        chunk_ids = (await self._session.scalars(statement)).all()
        for position, chunk_id in enumerate(chunk_ids, start=1):
            rankings.setdefault(chunk_id, {})[f"{kb.id}:keyword"] = position

    async def _load_authorized_chunks(self, chunk_ids: set[UUID]) -> list[IndexedChunk]:
        statement = (
            select(IndexedChunk)
            .join(IndexedDocument, IndexedDocument.id == IndexedChunk.document_id)
            .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
            .where(
                IndexedChunk.id.in_(chunk_ids),
                IndexedChunk.workspace_id == self._context.workspace.id,
                IndexedDocument.workspace_id == self._context.workspace.id,
                IndexedDocument.knowledge_base_id.in_([kb.id for kb in self._knowledge_bases]),
                IndexedDocument.status == "completed",
                IndexedChunk.version == IndexedDocument.version,
                StorageObject.workspace_id == self._context.workspace.id,
                StorageObject.deleted_at.is_(None),
                document_access_filter(self._context.workspace.id, self._context),
            )
        )
        return list((await self._session.scalars(statement)).all())

    async def _load_authorized_documents(
        self,
        document_ids: set[UUID],
    ) -> dict[UUID, IndexedDocument]:
        if not document_ids:
            return {}
        statement = (
            select(IndexedDocument)
            .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
            .where(
                IndexedDocument.id.in_(document_ids),
                IndexedDocument.workspace_id == self._context.workspace.id,
                IndexedDocument.knowledge_base_id.in_([kb.id for kb in self._knowledge_bases]),
                IndexedDocument.status == "completed",
                StorageObject.workspace_id == self._context.workspace.id,
                StorageObject.deleted_at.is_(None),
                document_access_filter(self._context.workspace.id, self._context),
            )
        )
        rows = (await self._session.scalars(statement)).all()
        return {row.id: row for row in rows}
