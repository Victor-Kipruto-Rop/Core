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
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.rag import (
    RAGEvaluationRun,
    RAGEvaluationSet,
    RAGModelComparison,
    RAGPromptTemplate,
    RAGRun,
)
from platform_api.rag.providers import ChatCompletion, ChatStreamEvent, LLMProviderError
from platform_api.rag.results import RankedChunk, SourceChunk
from platform_api.schemas.playground import (
    EvaluationCase,
    EvaluationRunRequest,
    EvaluationSetCreate,
    EvaluationSetUpdate,
    PromptTemplateCreate,
    PromptTemplateUpdate,
)
from platform_shared import Settings
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request


def _playground_context() -> WorkspaceContext:
    return cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            correlation_id="rag-playground-test",
            workspace=SimpleNamespace(settings={}),
        ),
    )


def _evaluation_case() -> EvaluationCase:
    return EvaluationCase(
        query="Find the policy",
        knowledge_base_ids=[uuid4()],
        expected_document_ids=[uuid4()],
    )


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
async def test_prompt_template_crud_records_revisions_and_workspace_scope() -> None:
    workspace_id = uuid4()
    ctx = _playground_context()
    added: list[object] = []
    now = datetime.now(UTC)

    def add(row: object) -> None:
        added.append(row)
        if isinstance(row, RAGPromptTemplate):
            row.id = uuid4()
            row.created_at = now
            row.updated_at = now

    async def flush() -> None:
        return None

    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=None),
            scalars=AsyncMock(),
            add=Mock(side_effect=add),
            flush=AsyncMock(side_effect=flush),
            commit=AsyncMock(),
            refresh=AsyncMock(),
            delete=AsyncMock(),
        ),
    )
    payload = PromptTemplateCreate(
        name="  Grounded answer  ",
        template="Answer {{question}} using {{knowledge_base_names}}",
    )

    created = await rag_playground.create_prompt_template(workspace_id, payload, ctx, session)
    template = next(item for item in added if isinstance(item, RAGPromptTemplate))
    session.scalar.side_effect = [template, None, template]
    updated = await rag_playground.update_prompt_template(
        workspace_id,
        template.id,
        PromptTemplateUpdate(
            name="Revised answer",
            template="Use {{question}}",
            expected_revision=1,
        ),
        ctx,
        session,
    )
    session.scalars.return_value = SimpleNamespace(all=Mock(return_value=[template]))
    listed = await rag_playground.list_prompt_templates(workspace_id, ctx, session)
    await rag_playground.delete_prompt_template(workspace_id, template.id, ctx, session)

    assert created["name"] == "Grounded answer"
    assert updated["revision"] == 2
    assert listed["items"][0]["id"] == str(template.id)
    session.delete.assert_awaited_once_with(template)
    assert session.commit.await_count == 3


@pytest.mark.asyncio
async def test_evaluation_set_crud_and_run_listing() -> None:
    workspace_id = uuid4()
    ctx = _playground_context()
    added: list[object] = []
    now = datetime.now(UTC)

    def add(row: object) -> None:
        added.append(row)
        if isinstance(row, RAGEvaluationSet):
            row.id = uuid4()
            row.created_at = now
            row.updated_at = now

    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=None),
            scalars=AsyncMock(),
            add=Mock(side_effect=add),
            flush=AsyncMock(),
            commit=AsyncMock(),
            refresh=AsyncMock(),
            delete=AsyncMock(),
        ),
    )
    case = _evaluation_case()
    created = await rag_playground.create_evaluation_set(
        workspace_id,
        EvaluationSetCreate(name="Policy checks", cases=[case]),
        ctx,
        session,
    )
    evaluation_set = next(item for item in added if isinstance(item, RAGEvaluationSet))
    session.scalar.side_effect = [evaluation_set, None, evaluation_set, evaluation_set]
    updated = await rag_playground.update_evaluation_set(
        workspace_id,
        evaluation_set.id,
        EvaluationSetUpdate(name="Updated checks", cases=[case], expected_revision=1),
        ctx,
        session,
    )
    run = SimpleNamespace(
        id=uuid4(),
        evaluation_set_id=evaluation_set.id,
        strategy="keyword",
        top_k=10,
        status="completed",
        metrics={"precision_at_k": 1.0},
        results=[],
        error_type=None,
        created_at=now,
        completed_at=now,
    )
    session.scalars.return_value = SimpleNamespace(all=Mock(return_value=[run]))
    listed_runs = await rag_playground.list_evaluation_runs(
        workspace_id, evaluation_set.id, ctx, session
    )
    await rag_playground.delete_evaluation_set(workspace_id, evaluation_set.id, ctx, session)

    assert created["name"] == "Policy checks"
    assert updated["revision"] == 2
    assert updated["cases"][0]["query"] == case.query
    assert listed_runs["items"][0]["status"] == "completed"
    session.delete.assert_awaited_once_with(evaluation_set)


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
async def test_evaluation_run_persists_metrics_for_retrieved_documents(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    knowledge_base_id = uuid4()
    document_id = uuid4()
    evaluation_set = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        cases=[
            {
                "query": "Find the policy",
                "knowledge_base_ids": [str(knowledge_base_id)],
                "expected_document_ids": [str(document_id)],
            }
        ],
    )
    knowledge_base = SimpleNamespace(id=knowledge_base_id, name="Policies")
    node = RankedChunk(
        node=SourceChunk(
            node_id="chunk-1",
            text="Policy text",
            metadata={"document_id": str(document_id)},
        ),
        score=0.9,
    )
    added: list[object] = []

    def add(row: object) -> None:
        added.append(row)
        if isinstance(row, RAGEvaluationRun):
            row.id = uuid4()
            row.created_at = datetime.now(UTC)

    class Retriever:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, query: str) -> list[RankedChunk]:
            assert query == "Find the policy"
            return [node]

    monkeypatch.setattr(
        rag_playground,
        "load_active_knowledge_bases",
        AsyncMock(return_value=[knowledge_base]),
    )
    monkeypatch.setattr(
        rag_playground,
        "WorkspaceHybridRetriever",
        Retriever,
    )
    monkeypatch.setattr(rag_playground, "get_settings", lambda: Settings(_env_file=None))
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=evaluation_set),
            add=Mock(side_effect=add),
            commit=AsyncMock(),
            refresh=AsyncMock(),
        ),
    )

    response = await rag_playground.run_evaluation(
        workspace_id,
        evaluation_set.id,
        EvaluationRunRequest(strategy="keyword", top_k=5),
        _playground_context(),
        session,
    )

    run = next(row for row in added if isinstance(row, RAGEvaluationRun))
    assert response["status"] == "completed"
    assert response["metrics"]["precision_at_k"] == 0.2
    assert response["metrics"]["recall_at_k"] == 1.0
    assert run.results[0]["retrieved_document_ids"] == [str(document_id)]
    assert session.commit.await_count == 3


@pytest.mark.asyncio
async def test_model_comparison_records_successful_and_failed_provider_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    knowledge_base = SimpleNamespace(id=uuid4(), name="Policies")
    node = RankedChunk(
        node=SourceChunk(
            node_id="chunk-1",
            text="Policy evidence",
            metadata={"document_id": str(uuid4())},
        ),
        score=0.9,
    )
    completion = ChatCompletion(
        content="The evidence supports this. [chunk-1]",
        provider="ollama",
        model="qwen3",
        input_tokens=8,
        output_tokens=5,
        latency_ms=12,
        response_id=None,
    )
    added: list[object] = []

    def add(row: object) -> None:
        added.append(row)
        if isinstance(row, RAGModelComparison):
            row.id = uuid4()
            row.created_at = datetime.now(UTC)

    class Retriever:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, _query: str) -> list[RankedChunk]:
            return [node]

    settings = Settings(
        _env_file=None,
        rag_llm_provider="ollama",
        rag_llm_model="qwen3",
        rag_llm_comparison_models=["llama3.2"],
    )
    monkeypatch.setattr(rag_playground, "get_settings", lambda: settings)
    monkeypatch.setattr(
        rag_playground,
        "load_active_knowledge_bases",
        AsyncMock(return_value=[knowledge_base]),
    )
    monkeypatch.setattr(rag_playground, "WorkspaceHybridRetriever", Retriever)
    monkeypatch.setattr(
        rag_playground,
        "external_content_is_authorized",
        AsyncMock(return_value=True),
    )
    monkeypatch.setattr(
        rag_playground,
        "complete_chat",
        AsyncMock(side_effect=[completion, LLMProviderError("provider_unavailable")]),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=None),
            add=Mock(side_effect=add),
            commit=AsyncMock(),
            refresh=AsyncMock(),
        ),
    )

    response = await rag_playground.compare_models(
        workspace_id,
        rag_playground.ModelComparisonRequest(
            query="What does the policy say?",
            knowledge_base_ids=[knowledge_base.id],
            strategy="keyword",
            top_k=5,
            models=["qwen3", "llama3.2"],
        ),
        _playground_context(),
        session,
    )

    comparison = next(row for row in added if isinstance(row, RAGModelComparison))
    assert response["status"] == "partial"
    assert response["results"][0]["citations"][0]["citation_id"] == "chunk-1"
    assert response["results"][1]["error_type"] == "provider_unavailable"
    assert comparison.status == "partial"
    assert session.commit.await_count == 3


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
