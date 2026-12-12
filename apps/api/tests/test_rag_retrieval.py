from datetime import UTC, datetime
from math import isclose
from uuid import uuid4

import pytest
from platform_api.api.v1.endpoints.rag import RetrievalRequest
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.core import Workspace, WorkspaceMembership
from platform_api.models.vector import KnowledgeBase
from platform_api.rag.retrieval import WorkspaceHybridRetriever, reciprocal_rank_fusion
from platform_api.vector.engine import VectorOperationError
from platform_api.vector.usage import embedding_provider_is_authorized
from sqlalchemy.ext.asyncio import AsyncSession


def test_reciprocal_rank_fusion_rewards_cross_channel_evidence() -> None:
    semantic_and_keyword = uuid4()
    keyword_only = uuid4()

    scores = reciprocal_rank_fusion(
        {
            semantic_and_keyword: {"kb:semantic": 1, "kb:keyword": 1},
            keyword_only: {"kb:keyword": 1},
        }
    )

    assert isclose(scores[semantic_and_keyword], 2 / 61, rel_tol=0, abs_tol=1e-12)
    assert isclose(scores[keyword_only], 1 / 61, rel_tol=0, abs_tol=1e-12)


def test_retrieval_request_rejects_duplicate_knowledge_bases() -> None:
    knowledge_base_id = uuid4()

    with pytest.raises(ValueError, match="knowledge_base_ids must be unique"):
        RetrievalRequest(
            query="find evidence",
            knowledge_base_ids=[knowledge_base_id, knowledge_base_id],
        )


@pytest.mark.parametrize(
    ("provider", "ollama_url", "authorized", "expected"),
    [
        ("openai", "http://localhost:11434", False, False),
        ("openai", "http://localhost:11434", True, True),
        ("ollama", "http://ollama:11434", False, True),
        ("ollama", "https://provider.example", False, False),
        ("ollama", "https://provider.example", True, True),
        ("ollama", "ftp://ollama:11434", True, False),
        ("ollama", "http://user:pass@ollama:11434", False, False),
    ],
)
def test_embedding_provider_authorization(
    provider: str,
    ollama_url: str,
    authorized: bool,
    expected: bool,
) -> None:
    assert embedding_provider_is_authorized(provider, ollama_url, authorized) is expected


@pytest.mark.asyncio
async def test_openai_query_embedding_requires_documented_authorization() -> None:
    workspace_id = uuid4()
    kb = KnowledgeBase(
        id=uuid4(),
        workspace_id=workspace_id,
        provider="openai",
        model="text-embedding-3-small",
        dimension=1536,
        external_embedding_authorized=False,
        collection="test-collection",
        status="active",
    )
    context = WorkspaceContext(
        principal=Principal(
            principal_id="test-user",
            principal_type="user",
            subject="test-subject",
            issuer="test-issuer",
            email=None,
            name=None,
        ),
        workspace=Workspace(
            id=workspace_id,
            name="Test workspace",
            slug="test-workspace",
            status="active",
            settings={},
        ),
        membership=WorkspaceMembership(
            workspace_id=workspace_id,
            user_id=uuid4(),
            role="member",
            joined_at=datetime.now(UTC),
        ),
        role=None,
        permissions=frozenset({"datasets.read"}),
        correlation_id="test-correlation",
    )
    embed_calls = 0

    async def embedder(
        _session: AsyncSession,
        _knowledge_base: KnowledgeBase,
        _texts: list[str],
    ) -> list[list[float]]:
        nonlocal embed_calls
        embed_calls += 1
        return [[0.0] * 1536]

    retriever = WorkspaceHybridRetriever(
        session=AsyncSession(),
        context=context,
        knowledge_bases=[kb],
        strategy="semantic",
        top_k=5,
        embedder=embedder,
    )

    with pytest.raises(VectorOperationError, match="external_embedding_not_authorized"):
        await retriever.aretrieve("confidential query")
    assert embed_calls == 0
