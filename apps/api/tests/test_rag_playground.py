"""Contracts and route registration for the managed RAG playground."""

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from platform_api.api.v1 import router as api_router
from platform_api.api.v1.endpoints import rag as rag_endpoints
from platform_api.api.v1.endpoints import rag_playground
from platform_api.api.v1.endpoints.rag import AnswerRequest
from platform_api.models.rag import RAGRun
from platform_api.rag.providers import ChatCompletion, ChatStreamEvent
from platform_api.rag.results import RankedChunk, SourceChunk
from platform_api.schemas.playground import EvaluationCase, PromptTemplateCreate
from platform_shared import Settings
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request


def test_playground_routes_are_registered() -> None:
    paths = {route.path for route in api_router.router.routes}

    assert "/api/v1/workspaces/{workspace_id}/rag/prompt-templates" in paths
    assert "/api/v1/workspaces/{workspace_id}/rag/evaluation-sets" in paths
    assert (
        "/api/v1/workspaces/{workspace_id}/rag/evaluation-sets/{evaluation_set_id}/runs"
    ) in paths
    assert "/api/v1/workspaces/{workspace_id}/rag/models" in paths
    assert "/api/v1/workspaces/{workspace_id}/rag/model-comparisons" in paths
    assert (
        "/api/v1/workspaces/{workspace_id}/rag/conversations/{conversation_id}/turns/stream"
    ) in paths


def test_prompt_templates_reject_unknown_variables() -> None:
    with pytest.raises(ValidationError, match="unsupported variables"):
        PromptTemplateCreate(
            name="Unsafe template",
            template="Use {{system_override}}",
        )

    payload = PromptTemplateCreate(
        name="Grounded answer",
        template="Answer {{question}} using {{knowledge_base_names}}",
    )
    assert payload.name == "Grounded answer"


def test_evaluation_cases_require_unique_workspace_inputs() -> None:
    knowledge_base_id = uuid4()
    document_id = uuid4()
    with pytest.raises(ValidationError, match="knowledge_base_ids must be unique"):
        EvaluationCase(
            query="Where is the report?",
            knowledge_base_ids=[knowledge_base_id, knowledge_base_id],
            expected_document_ids=[document_id],
        )


@pytest.mark.asyncio
async def test_comparison_model_catalog_exposes_only_configured_models(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        _env_file=None,
        rag_llm_provider="ollama",
        rag_llm_model="qwen3",
        rag_llm_comparison_models=["llama3.2"],
    )
    monkeypatch.setattr(rag_playground, "get_settings", lambda: settings)

    response = await rag_playground.list_comparison_models(
        SimpleNamespace(workspace=SimpleNamespace(settings={}))
    )

    assert response == {
        "provider": "ollama",
        "configured": True,
        "models": ["qwen3", "llama3.2"],
        "comparison_enabled": True,
    }


@pytest.mark.asyncio
async def test_comparison_is_disabled_without_a_configured_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        _env_file=None,
        rag_llm_provider=None,
        rag_llm_model="qwen3",
        rag_llm_comparison_models=["llama3.2"],
    )
    monkeypatch.setattr(rag_playground, "get_settings", lambda: settings)

    response = await rag_playground.list_comparison_models(
        SimpleNamespace(workspace=SimpleNamespace(settings={}))
    )

    assert response["configured"] is False
    assert response["comparison_enabled"] is False


@pytest.mark.asyncio
async def test_cancelling_a_stream_persists_the_run_as_cancelled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    knowledge_base = SimpleNamespace(id=uuid4(), name="Test knowledge base")
    conversation = SimpleNamespace(
        id=uuid4(),
        title="New conversation",
        updated_at=datetime.now(UTC),
    )
    context = SimpleNamespace(
        workspace=SimpleNamespace(settings={}),
        membership=SimpleNamespace(user_id=user_id),
        principal=SimpleNamespace(principal_type="user"),
        correlation_id="stream-cancellation-test",
    )
    node = RankedChunk(
        node=SourceChunk(node_id="chunk-1", text="Evidence text", metadata={}),
        score=0.9,
    )

    class SessionStub:
        def __init__(self) -> None:
            self.runs: list[RAGRun] = []
            self.commit = AsyncMock()
            self.add = Mock(side_effect=self._add)

        def _add(self, row: object) -> None:
            if isinstance(row, RAGRun):
                row.id = uuid4()
                row.created_at = datetime.now(UTC)
                row.updated_at = row.created_at
                self.runs.append(row)

    class RetrieverStub:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, _query: str) -> list[RankedChunk]:
            return [node]

    async def stream_forever(*_args: object, **_kwargs: object) -> AsyncIterator[ChatStreamEvent]:
        yield ChatStreamEvent(content="A partial answer")
        await asyncio.Event().wait()

    session = SessionStub()
    monkeypatch.setattr(
        rag_endpoints,
        "_owned_conversation",
        AsyncMock(return_value=conversation),
    )
    monkeypatch.setattr(
        rag_endpoints,
        "load_active_knowledge_bases",
        AsyncMock(return_value=[knowledge_base]),
    )
    monkeypatch.setattr(
        rag_endpoints,
        "query_embedding_is_authorized",
        lambda *_args: True,
    )
    monkeypatch.setattr(
        rag_endpoints,
        "external_content_is_authorized",
        AsyncMock(return_value=True),
    )
    monkeypatch.setattr(rag_endpoints, "WorkspaceHybridRetriever", RetrieverStub)
    monkeypatch.setattr(rag_endpoints, "stream_chat", stream_forever)
    monkeypatch.setattr(
        rag_endpoints,
        "get_settings",
        lambda: Settings(_env_file=None),
    )

    response = await rag_endpoints.stream_conversation_answer(
        workspace_id,
        uuid4(),
        AnswerRequest(
            query="What does the evidence say?",
            knowledge_base_ids=[knowledge_base.id],
            strategy="keyword",
        ),
        cast(Request, SimpleNamespace(is_disconnected=AsyncMock(return_value=False))),
        context,
        cast(AsyncSession, session),
    )
    started = asyncio.Event()

    async def consume_stream() -> None:
        try:
            async for chunk in response.body_iterator:
                if "event: delta" in str(chunk):
                    started.set()
                await asyncio.sleep(0)
        finally:
            iterator = cast(AsyncIterator[str], response.body_iterator)
            await iterator.aclose()

    task = asyncio.create_task(consume_stream())
    await asyncio.wait_for(started.wait(), timeout=1)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    assert session.runs[0].status == "cancelled"
    assert session.runs[0].error_type == "request_cancelled"
    assert session.commit.await_count >= 3


@pytest.mark.asyncio
async def test_successful_stream_persists_only_the_citation_validated_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    knowledge_base = SimpleNamespace(id=uuid4(), name="Test knowledge base")
    conversation = SimpleNamespace(
        id=uuid4(),
        title="New conversation",
        updated_at=datetime.now(UTC),
    )
    context = SimpleNamespace(
        workspace=SimpleNamespace(settings={}),
        membership=SimpleNamespace(user_id=user_id),
        principal=SimpleNamespace(principal_type="user"),
        correlation_id="stream-completion-test",
    )
    node = RankedChunk(
        node=SourceChunk(node_id="chunk-1", text="Evidence text", metadata={}),
        score=0.9,
    )
    completion = ChatCompletion(
        content="The evidence supports this answer. [chunk-1]",
        provider="ollama",
        model="qwen3",
        input_tokens=12,
        output_tokens=7,
        latency_ms=42,
        response_id=None,
    )

    class SessionStub:
        def __init__(self) -> None:
            self.runs: list[RAGRun] = []
            self.added: list[object] = []
            self.commit = AsyncMock()
            self.add = Mock(side_effect=self._add)

        def _add(self, row: object) -> None:
            self.added.append(row)
            if isinstance(row, RAGRun):
                row.id = uuid4()
                row.created_at = datetime.now(UTC)
                row.updated_at = row.created_at
                self.runs.append(row)

    class RetrieverStub:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, _query: str) -> list[RankedChunk]:
            return [node]

    async def stream_answer(*_args: object, **_kwargs: object) -> AsyncIterator[ChatStreamEvent]:
        yield ChatStreamEvent(content="The evidence supports this answer.")
        yield ChatStreamEvent(content="", completion=completion)

    async def never_disconnect(_request: Request) -> None:
        await asyncio.Event().wait()

    session = SessionStub()
    monkeypatch.setattr(
        rag_endpoints,
        "_owned_conversation",
        AsyncMock(return_value=conversation),
    )
    monkeypatch.setattr(
        rag_endpoints,
        "load_active_knowledge_bases",
        AsyncMock(return_value=[knowledge_base]),
    )
    monkeypatch.setattr(
        rag_endpoints,
        "query_embedding_is_authorized",
        lambda *_args: True,
    )
    monkeypatch.setattr(
        rag_endpoints,
        "external_content_is_authorized",
        AsyncMock(return_value=True),
    )
    monkeypatch.setattr(rag_endpoints, "WorkspaceHybridRetriever", RetrieverStub)
    monkeypatch.setattr(rag_endpoints, "stream_chat", stream_answer)
    monkeypatch.setattr(rag_endpoints, "_wait_for_request_disconnect", never_disconnect)
    monkeypatch.setattr(
        rag_endpoints,
        "get_settings",
        lambda: Settings(_env_file=None),
    )

    response = await rag_endpoints.stream_conversation_answer(
        workspace_id,
        uuid4(),
        AnswerRequest(
            query="What does the evidence say?",
            knowledge_base_ids=[knowledge_base.id],
            strategy="keyword",
        ),
        cast(Request, SimpleNamespace()),
        context,
        cast(AsyncSession, session),
    )
    chunks = [str(chunk) async for chunk in response.body_iterator]

    assert any("event: delta" in chunk for chunk in chunks)
    complete_event = next(chunk for chunk in chunks if "event: complete" in chunk)
    assert completion.content in complete_event
    assert session.runs[0].status == "completed"
    assert session.runs[0].answer == completion.content
    assert session.runs[0].citations == [{"citation_id": "chunk-1", "source": {}}]
    assert session.runs[0].provider == "ollama"
    assert session.runs[0].model == "qwen3"
    assert session.commit.await_count >= 4
