"""Permission-aware hybrid retrieval endpoints."""

from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.vector import KnowledgeBase
from ....rag.retrieval import WorkspaceHybridRetriever
from ....vector.engine import VectorOperationError

router = APIRouter(prefix="/workspaces/{workspace_id}/rag", tags=["rag"])


class RetrievalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=4000)
    knowledge_base_ids: list[UUID] = Field(min_length=1, max_length=20)
    strategy: Literal["semantic", "keyword", "hybrid"] = "hybrid"
    top_k: int = Field(default=10, ge=1, le=50)
    semantic_min_score: float | None = Field(default=None, ge=0, le=1)

    @model_validator(mode="after")
    def unique_knowledge_bases(self) -> "RetrievalRequest":
        if len(set(self.knowledge_base_ids)) != len(self.knowledge_base_ids):
            raise ValueError("knowledge_base_ids must be unique")
        return self


@router.post("/retrieve")
async def retrieve(
    workspace_id: UUID,
    body: RetrievalRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    knowledge_bases = list(
        (
            await session.scalars(
                select(KnowledgeBase).where(
                    KnowledgeBase.workspace_id == workspace_id,
                    KnowledgeBase.id.in_(body.knowledge_base_ids),
                    KnowledgeBase.status == "active",
                    KnowledgeBase.deleted_at.is_(None),
                )
            )
        ).all()
    )
    if len(knowledge_bases) != len(body.knowledge_base_ids):
        raise HTTPException(404, "One or more knowledge bases are unavailable")
    if body.strategy in {"semantic", "hybrid"} and any(
        kb.provider == "openai" and not kb.external_embedding_authorized for kb in knowledge_bases
    ):
        raise HTTPException(403, "External query embedding is not authorized")

    try:
        retriever = WorkspaceHybridRetriever(
            session,
            context,
            knowledge_bases,
            strategy=body.strategy,
            top_k=body.top_k,
            semantic_min_score=body.semantic_min_score,
        )
        nodes = await retriever.aretrieve(body.query.strip())
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        if str(exc) == "empty_query":
            raise HTTPException(422, "Query must not be blank") from exc
        raise

    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="rag.retrieve",
            resource_type="rag_query",
            resource_id=uuid4(),
            outcome="success",
            request_id=context.correlation_id,
            metadata_={
                "knowledge_base_ids": [str(kb.id) for kb in knowledge_bases],
                "strategy": body.strategy,
                "top_k": body.top_k,
                "result_count": len(nodes),
            },
        )
    )
    await session.commit()

    return {
        "items": [
            {
                "citation_id": node.node.node_id,
                "text": node.node.get_content(),
                "score": node.score,
                "source": node.node.metadata,
            }
            for node in nodes
        ]
    }
