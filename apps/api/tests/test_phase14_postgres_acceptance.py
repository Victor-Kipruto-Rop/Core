"""Persistence acceptance for Phase 14 workflows on disposable PostgreSQL."""

import asyncio
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass
from types import SimpleNamespace
from typing import cast
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import platform_api.models  # noqa: F401
import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints import pipelines, rag_playground
from platform_api.core.exceptions import ConflictError
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.database.base import Base
from platform_api.models.audit import AuditLog
from platform_api.models.core import User, Workspace
from platform_api.models.pipeline import Pipeline, PipelineDraft
from platform_api.models.rag import RAGEvaluationRun, RAGModelComparison, RAGPromptTemplate
from platform_api.models.vector import KnowledgeBase
from platform_api.rag.providers import ChatCompletion, LLMProviderError
from platform_api.rag.results import RankedChunk, SourceChunk
from platform_api.schemas.playground import (
    EvaluationCase,
    EvaluationRunRequest,
    EvaluationSetCreate,
    PromptTemplateCreate,
    PromptTemplateUpdate,
)
from platform_api.vector.engine import VectorOperationError
from platform_shared import Settings
from sqlalchemy import delete, func, inspect, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

pytestmark = pytest.mark.integration


@dataclass(frozen=True)
class Phase14Scope:
    session: AsyncSession
    workspace_id: UUID
    user_id: UUID
    context: WorkspaceContext


@pytest.fixture
async def phase14_session() -> AsyncIterator[AsyncSession]:
    database_url = os.environ.get("PHASE14_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("Set PHASE14_TEST_DATABASE_URL to a disposable database.")
    parsed_url = urlsplit(database_url)
    if parsed_url.hostname not in {"127.0.0.1", "localhost"} or parsed_url.path != "/phase14_test":
        pytest.fail(
            "Phase 14 database acceptance only runs against localhost/phase14_test; "
            "use a disposable database."
        )

    engine = create_async_engine(database_url, pool_pre_ping=True)
    try:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
            table_names = await connection.run_sync(
                lambda sync_connection: set(inspect(sync_connection).get_table_names())
            )
        required_tables = {
            "rag_prompt_templates",
            "rag_evaluation_sets",
            "rag_evaluation_runs",
            "rag_model_comparisons",
        }
        if not required_tables.issubset(table_names):
            pytest.fail("The isolated database is missing Phase 14 workflow tables.")
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as session:
            yield session
    finally:
        await engine.dispose()


@pytest.fixture
async def phase14_scope(phase14_session: AsyncSession) -> AsyncIterator[Phase14Scope]:
    user = User(
        email=f"phase14-{uuid4().hex}@example.test",
        display_name="Phase 14 Integration Test",
    )
    workspace = Workspace(
        name="Phase 14 Integration Test",
        slug=f"phase14-{uuid4().hex}",
    )
    phase14_session.add_all([user, workspace])
    await phase14_session.commit()
    user_id = user.id
    workspace_id = workspace.id
    context = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=user_id),
            principal=SimpleNamespace(principal_type="user"),
            correlation_id=f"phase14-{uuid4().hex}",
            workspace=workspace,
        ),
    )
    try:
        yield Phase14Scope(
            session=phase14_session,
            workspace_id=workspace_id,
            user_id=user_id,
            context=context,
        )
    finally:
        await phase14_session.rollback()
        await phase14_session.execute(delete(Workspace).where(Workspace.id == workspace_id))
        await phase14_session.execute(delete(User).where(User.id == user_id))
        await phase14_session.commit()


async def _create_knowledge_base(
    scope: Phase14Scope,
    name: str = "Phase 14 test knowledge base",
) -> KnowledgeBase:
    knowledge_base = KnowledgeBase(
        workspace_id=scope.workspace_id,
        name=name,
        provider="ollama",
        model="test-embedding",
        dimension=3,
        collection=f"phase14-{uuid4().hex}",
    )
    scope.session.add(knowledge_base)
    await scope.session.commit()
    await scope.session.refresh(knowledge_base)
    return knowledge_base


def _retrieved_node(document_id: UUID, node_id: str) -> RankedChunk:
    return RankedChunk(
        node=SourceChunk(
            node_id=node_id,
            text=f"Synthetic evidence for {document_id}",
            metadata={"document_id": str(document_id)},
        ),
        score=0.9,
    )


@pytest.mark.asyncio
async def test_prompt_template_crud_revision_scope_and_audit_persist(
    phase14_scope: Phase14Scope,
) -> None:
    scope = phase14_scope
    created = await rag_playground.create_prompt_template(
        scope.workspace_id,
        PromptTemplateCreate(name="Answer style", template="Answer {{question}}"),
        scope.context,
        scope.session,
    )
    template_id = UUID(str(created["id"]))

    updated = await rag_playground.update_prompt_template(
        scope.workspace_id,
        template_id,
        PromptTemplateUpdate(
            name="Answer style",
            template="Answer {{question}} with evidence.",
            expected_revision=1,
        ),
        scope.context,
        scope.session,
    )
    assert updated["revision"] == 2
    with pytest.raises(HTTPException) as duplicate_create:
        await rag_playground.create_prompt_template(
            scope.workspace_id,
            PromptTemplateCreate(name="Answer style", template="{{question}}"),
            scope.context,
            scope.session,
        )
    assert duplicate_create.value.status_code == 409
    with pytest.raises(HTTPException) as stale_update:
        await rag_playground.update_prompt_template(
            scope.workspace_id,
            template_id,
            PromptTemplateUpdate(
                name="Answer style",
                template="Stale {{question}}",
                expected_revision=1,
            ),
            scope.context,
            scope.session,
        )
    assert stale_update.value.status_code == 409

    with pytest.raises(HTTPException) as cross_workspace_update:
        await rag_playground.update_prompt_template(
            uuid4(),
            template_id,
            PromptTemplateUpdate(
                name="Cross-workspace",
                template="{{question}}",
                expected_revision=2,
            ),
            scope.context,
            scope.session,
        )
    assert cross_workspace_update.value.status_code == 404

    await rag_playground.delete_prompt_template(
        scope.workspace_id,
        template_id,
        scope.context,
        scope.session,
    )
    assert await scope.session.get(RAGPromptTemplate, template_id) is None
    audit_actions = list(
        (
            await scope.session.scalars(
                select(AuditLog.action).where(
                    AuditLog.workspace_id == scope.workspace_id,
                    AuditLog.resource_id == template_id,
                )
            )
        ).all()
    )
    assert set(audit_actions) == {
        "rag.prompt_template_created",
        "rag.prompt_template_updated",
        "rag.prompt_template_deleted",
    }


@pytest.mark.asyncio
async def test_evaluation_persists_multi_case_metrics_and_cascades_with_set(
    monkeypatch: pytest.MonkeyPatch,
    phase14_scope: Phase14Scope,
) -> None:
    scope = phase14_scope
    knowledge_base = await _create_knowledge_base(scope)
    first_document, second_document = uuid4(), uuid4()
    first_node = _retrieved_node(first_document, "first-chunk")
    second_node = _retrieved_node(second_document, "second-chunk")
    cases = [
        EvaluationCase(
            query="first question",
            knowledge_base_ids=[knowledge_base.id],
            expected_document_ids=[first_document],
        ),
        EvaluationCase(
            query="second question",
            knowledge_base_ids=[knowledge_base.id],
            expected_document_ids=[second_document],
        ),
    ]
    created = await rag_playground.create_evaluation_set(
        scope.workspace_id,
        EvaluationSetCreate(name="Two case set", cases=cases),
        scope.context,
        scope.session,
    )
    evaluation_set_id = UUID(str(created["id"]))

    class RetrieverStub:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, query: str) -> list[RankedChunk]:
            return [first_node] if query == "first question" else [second_node]

    monkeypatch.setattr(rag_playground, "WorkspaceHybridRetriever", RetrieverStub)
    monkeypatch.setattr(
        rag_playground,
        "get_settings",
        lambda: Settings(_env_file=None),
    )

    result = await rag_playground.run_evaluation(
        scope.workspace_id,
        evaluation_set_id,
        EvaluationRunRequest(strategy="keyword", top_k=2),
        scope.context,
        scope.session,
    )
    assert result["status"] == "completed"
    assert result["metrics"] == {
        "case_count": 2,
        "precision_at_k": 0.5,
        "recall_at_k": 1.0,
        "mean_reciprocal_rank": 1.0,
    }
    assert len(result["results"]) == 2

    stored_run = await scope.session.scalar(
        select(RAGEvaluationRun).where(RAGEvaluationRun.id == UUID(str(result["id"])))
    )
    assert stored_run is not None
    history = await rag_playground.list_evaluation_runs(
        scope.workspace_id,
        evaluation_set_id,
        scope.context,
        scope.session,
    )
    assert len(history["items"]) == 1

    await rag_playground.delete_evaluation_set(
        scope.workspace_id,
        evaluation_set_id,
        scope.context,
        scope.session,
    )
    remaining_runs = await scope.session.scalar(
        select(func.count())
        .select_from(RAGEvaluationRun)
        .where(RAGEvaluationRun.evaluation_set_id == evaluation_set_id)
    )
    assert remaining_runs == 0


@pytest.mark.asyncio
async def test_evaluation_retrieval_failure_is_persisted(
    monkeypatch: pytest.MonkeyPatch,
    phase14_scope: Phase14Scope,
) -> None:
    scope = phase14_scope
    knowledge_base = await _create_knowledge_base(scope)
    created = await rag_playground.create_evaluation_set(
        scope.workspace_id,
        EvaluationSetCreate(
            name="Failure set",
            cases=[
                EvaluationCase(
                    query="unavailable index",
                    knowledge_base_ids=[knowledge_base.id],
                    expected_document_ids=[uuid4()],
                )
            ],
        ),
        scope.context,
        scope.session,
    )
    evaluation_set_id = UUID(str(created["id"]))

    class FailingRetriever:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, _query: str) -> list[RankedChunk]:
            raise VectorOperationError("index_unavailable")

    monkeypatch.setattr(rag_playground, "WorkspaceHybridRetriever", FailingRetriever)
    monkeypatch.setattr(
        rag_playground,
        "get_settings",
        lambda: Settings(_env_file=None),
    )

    with pytest.raises(HTTPException) as retrieval_failure:
        await rag_playground.run_evaluation(
            scope.workspace_id,
            evaluation_set_id,
            EvaluationRunRequest(strategy="keyword", top_k=3),
            scope.context,
            scope.session,
        )
    assert retrieval_failure.value.status_code == 503
    failed_run = await scope.session.scalar(
        select(RAGEvaluationRun).where(RAGEvaluationRun.evaluation_set_id == evaluation_set_id)
    )
    assert failed_run is not None
    assert failed_run.status == "failed"
    assert failed_run.error_type == "index_unavailable"


@pytest.mark.asyncio
async def test_model_comparison_persists_partial_results_and_owner_scope(
    monkeypatch: pytest.MonkeyPatch,
    phase14_scope: Phase14Scope,
) -> None:
    scope = phase14_scope
    knowledge_base = await _create_knowledge_base(scope)
    template = await rag_playground.create_prompt_template(
        scope.workspace_id,
        PromptTemplateCreate(name="Comparison prompt", template="{{question}}"),
        scope.context,
        scope.session,
    )
    template_id = UUID(str(template["id"]))
    evidence_node = RankedChunk(
        node=SourceChunk(node_id="evidence-chunk", text="Shared synthetic evidence", metadata={}),
        score=0.95,
    )
    received_messages: list[object] = []

    class RetrieverStub:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def aretrieve(self, _query: str) -> list[RankedChunk]:
            return [evidence_node]

    async def complete_stub(
        messages: list[object],
        *,
        external_content_authorized: bool,
        model_override: str | None = None,
    ) -> ChatCompletion:
        assert external_content_authorized
        received_messages.append(messages)
        if model_override == "model-c":
            raise LLMProviderError("provider_timeout")
        return ChatCompletion(
            content=f"Grounded result for {model_override}. [evidence-chunk]",
            provider="ollama",
            model=model_override or "unknown",
            input_tokens=14,
            output_tokens=8,
            latency_ms=35,
            response_id=None,
        )

    monkeypatch.setattr(rag_playground, "WorkspaceHybridRetriever", RetrieverStub)
    monkeypatch.setattr(rag_playground, "complete_chat", complete_stub)
    monkeypatch.setattr(
        rag_playground,
        "external_content_is_authorized",
        lambda *_args: _true_async(),
    )
    monkeypatch.setattr(
        rag_playground,
        "get_settings",
        lambda: Settings(
            _env_file=None,
            rag_llm_provider="ollama",
            rag_llm_model="model-a",
            rag_llm_comparison_models=["model-b", "model-c"],
        ),
    )

    response = await rag_playground.compare_models(
        scope.workspace_id,
        rag_playground.ModelComparisonRequest(
            query="What does the evidence say?",
            knowledge_base_ids=[knowledge_base.id],
            strategy="keyword",
            top_k=3,
            models=["model-a", "model-b", "model-c"],
            prompt_template_id=template_id,
        ),
        scope.context,
        scope.session,
    )
    comparison_id = UUID(str(response["id"]))
    assert response["status"] == "partial"
    results = response["results"]
    assert [item["status"] for item in results] == [
        "completed",
        "completed",
        "failed",
    ]
    assert results[-1]["error_type"] == "provider_timeout"
    assert received_messages[0] == received_messages[1] == received_messages[2]

    stored_comparison = await scope.session.get(RAGModelComparison, comparison_id)
    assert stored_comparison is not None
    assert len(stored_comparison.evidence) == 1
    own_history = await rag_playground.list_model_comparisons(
        scope.workspace_id,
        scope.context,
        scope.session,
    )
    assert [item["id"] for item in own_history["items"]] == [str(comparison_id)]
    another_owner = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            correlation_id="phase14-other-owner",
        ),
    )
    other_history = await rag_playground.list_model_comparisons(
        scope.workspace_id,
        another_owner,
        scope.session,
    )
    assert other_history["items"] == []

    await rag_playground.delete_prompt_template(
        scope.workspace_id,
        template_id,
        scope.context,
        scope.session,
    )
    await scope.session.refresh(stored_comparison)
    assert stored_comparison.prompt_template_id is None


@pytest.mark.asyncio
async def test_concurrent_first_draft_saves_serialize_and_reject_stale_revision(
    phase14_scope: Phase14Scope,
) -> None:
    scope = phase14_scope
    pipeline_id = uuid4()
    scope.session.add(
        Pipeline(
            id=pipeline_id,
            workspace_id=scope.workspace_id,
            name="Concurrent draft",
            status="draft",
        )
    )
    await scope.session.commit()

    engine = scope.session.bind
    assert engine is not None
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    request = SimpleNamespace(state=SimpleNamespace(correlation_id="phase14-draft-race"))

    async def attempt_save(label: str) -> int:
        async with session_factory() as session:
            try:
                result = await pipelines.save_pipeline_draft(
                    scope.workspace_id,
                    pipeline_id,
                    pipelines.PipelineDraftWrite(
                        definition={
                            "schema_version": 1,
                            "nodes": [],
                            "edges": [],
                            "editor": label,
                        },
                        expected_revision=0,
                    ),
                    request,
                    scope.context,
                    session,
                )
            except ConflictError:
                return 409
            return int(result["data"]["revision"])

    outcomes = await asyncio.gather(attempt_save("editor-a"), attempt_save("editor-b"))
    assert sorted(outcomes) == [1, 409]
    saved_draft = await scope.session.scalar(
        select(PipelineDraft).where(PipelineDraft.pipeline_id == pipeline_id)
    )
    assert saved_draft is not None
    assert saved_draft.revision == 1
    assert saved_draft.definition["editor"] in {"editor-a", "editor-b"}


async def _true_async() -> bool:
    return True
