"""Regression coverage for SQLAlchemy JSON result replacement across run commits."""

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from platform_api.api.v1.endpoints import rag_playground
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.rag import RAGEvaluationRun
from platform_api.rag.results import RankedChunk, SourceChunk
from platform_api.schemas.playground import EvaluationRunRequest
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_each_evaluation_commit_replaces_the_json_result_list(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id, set_id, knowledge_base_id, document_id = (uuid4() for _ in range(4))
    evidence = RankedChunk(
        node=SourceChunk(
            node_id=str(uuid4()), text="example", metadata={"document_id": str(document_id)}
        ),
        score=0.04,
    )
    retriever = SimpleNamespace(aretrieve=AsyncMock(side_effect=[[evidence], []]))
    monkeypatch.setattr(rag_playground, "WorkspaceHybridRetriever", lambda *_a, **_k: retriever)
    monkeypatch.setattr(
        rag_playground,
        "load_active_knowledge_bases",
        AsyncMock(return_value=[SimpleNamespace(id=knowledge_base_id)]),
    )
    monkeypatch.setattr(rag_playground, "_record_audit", Mock())
    session = AsyncMock()
    session.scalar.return_value = SimpleNamespace(
        id=set_id,
        cases=[
            {
                "query": query,
                "knowledge_base_ids": [str(knowledge_base_id)],
                "expected_document_ids": [str(document_id)],
            }
            for query in ("found", "miss")
        ],
    )
    persisted_lists: list[list[dict[str, Any]]] = []
    pending: list[RAGEvaluationRun] = []

    def add(run: RAGEvaluationRun) -> None:
        run.id = uuid4()
        run.created_at = datetime.now(UTC)
        pending.append(run)

    async def commit() -> None:
        result = pending[0].results
        # Plain JSON columns are dirty only after replacement, not in-place mutation.
        if not persisted_lists or persisted_lists[-1] is not result:
            persisted_lists.append(result)

    session.add = Mock(side_effect=add)
    session.commit.side_effect = commit
    result = await rag_playground.run_evaluation(
        workspace_id,
        set_id,
        EvaluationRunRequest(strategy="keyword", top_k=2),
        cast(WorkspaceContext, SimpleNamespace(membership=SimpleNamespace(user_id=uuid4()))),
        cast(AsyncSession, session),
    )

    assert [len(items) for items in persisted_lists] == [0, 1, 2]
    assert result["metrics"] == {
        "case_count": 2,
        "precision_at_k": 0.25,
        "recall_at_k": 0.5,
        "mean_reciprocal_rank": 0.5,
    }
