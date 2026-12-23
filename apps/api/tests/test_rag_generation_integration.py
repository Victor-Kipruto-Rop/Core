"""Live persistence and authorization acceptance for grounded RAG turns."""

import os
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID, uuid4

import pyarrow as pa
import pytest
from platform_api.api.v1.endpoints import rag as rag_endpoints
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.database.engine import engine
from platform_api.models.core import User, Workspace, WorkspaceMembership
from platform_api.models.dataset import Dataset, DatasetVersion
from platform_api.models.rag import RAGRun
from platform_api.models.storage import StorageConnection, StorageObject
from platform_api.models.vector import IndexedChunk, IndexedDocument, KnowledgeBase
from platform_api.rag.analytical import (
    AnalyticalAggregation,
    AnalyticalQuery,
    AnalyticalTable,
)
from platform_api.rag.connection import WorkspaceModel
from platform_api.rag.providers import ChatCompletion, ChatMessage, LLMProviderError
from platform_api.rag.results import RankedChunk, SourceChunk
from platform_api.vector.engine import point_id
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE13_RAG_ACCEPTANCE") == "1"


@asynccontextmanager
async def _isolated_connection() -> AsyncIterator[AsyncConnection]:
    await engine.dispose()
    try:
        async with engine.connect() as connection:
            yield connection
    finally:
        await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE13_RAG_ACCEPTANCE=1 to run against PostgreSQL.",
)
async def test_conversation_turns_persist_grounded_evidence_and_reject_bad_citations(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_connection() as connection:
        transaction = await connection.begin()
        workspace_id, user_id, membership_id = uuid4(), uuid4(), uuid4()
        connection_id, storage_object_id, knowledge_base_id = uuid4(), uuid4(), uuid4()
        document_id = uuid4()
        chunk_id = point_id(document_id, 1, 0)
        try:
            async with AsyncSession(
                bind=connection,
                expire_on_commit=False,
                join_transaction_mode="create_savepoint",
            ) as session:
                workspace = Workspace(
                    id=workspace_id,
                    name="RAG answer acceptance",
                    slug=f"phase13-rag-answer-{workspace_id.hex}",
                    status="active",
                    settings={},
                )
                user = User(
                    id=user_id,
                    external_identity_id=f"phase13-rag-{user_id.hex}",
                    identity_issuer="https://phase13-rag-acceptance.example.test",
                    email=f"{user_id.hex}@example.test",
                    display_name="RAG acceptance",
                    status="active",
                    email_verified=True,
                )
                session.add_all([workspace, user])
                await session.flush()
                membership = WorkspaceMembership(
                    id=membership_id,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    role="analyst",
                    status="active",
                    joined_at=datetime.now(UTC),
                    authorization_version=1,
                )
                session.add(membership)
                await session.flush()
                connection_row = StorageConnection(
                    id=connection_id,
                    workspace_id=workspace_id,
                    name=f"RAG source {uuid4().hex}",
                    provider="aws_s3",
                    region="us-east-1",
                    bucket="phase13-rag",
                    status="configured",
                    read_enabled=True,
                    write_enabled=True,
                )
                session.add(connection_row)
                await session.flush()
                storage_object = StorageObject(
                    id=storage_object_id,
                    workspace_id=workspace_id,
                    connection_id=connection_id,
                    object_key=f"workspaces/{workspace_id}/evidence.txt",
                    storage_layer="documents",
                    content_type="text/plain",
                    byte_size=24,
                    checksum_sha256="a" * 64,
                    status="committed",
                    metadata_={"external_llm_allowed": True},
                )
                session.add(storage_object)
                await session.flush()
                knowledge_base = KnowledgeBase(
                    id=knowledge_base_id,
                    workspace_id=workspace_id,
                    name="RAG answer acceptance",
                    provider="openai",
                    model="text-embedding-3-small",
                    dimension=3,
                    collection=f"phase13-rag-{knowledge_base_id.hex}",
                )
                session.add(knowledge_base)
                await session.flush()
                document = IndexedDocument(
                    id=document_id,
                    workspace_id=workspace_id,
                    knowledge_base_id=knowledge_base_id,
                    storage_object_id=storage_object_id,
                    owner_user_id=user_id,
                    content_hash="b" * 64,
                    version=1,
                    status="completed",
                    chunk_count=1,
                    byte_size=24,
                )
                session.add(document)
                await session.flush()
                evidence_text = "The source supports this fact."
                session.add(
                    IndexedChunk(
                        id=chunk_id,
                        workspace_id=workspace_id,
                        document_id=document_id,
                        version=1,
                        ordinal=0,
                        content_hash="c" * 64,
                        text=evidence_text,
                        source_start=0,
                        source_end=len(evidence_text),
                    )
                )
                await session.flush()
                context = WorkspaceContext(
                    principal=Principal(
                        principal_id=str(user_id),
                        principal_type="user",
                        subject=f"phase13-rag-{user_id.hex}",
                        issuer="https://phase13-rag-acceptance.example.test",
                        email=f"{user_id.hex}@example.test",
                        name="RAG acceptance",
                    ),
                    workspace=workspace,
                    membership=membership,
                    role=None,
                    permissions=frozenset({"datasets.read"}),
                    correlation_id="phase13-rag-acceptance",
                )
                conversation_response = await rag_endpoints.create_conversation(
                    workspace_id,
                    rag_endpoints.ConversationCreate(title="New conversation"),
                    context,
                    session,
                )
                conversation_id = UUID(str(conversation_response["id"]))

                source_metadata = {
                    "workspace_id": str(workspace_id),
                    "knowledge_base_id": str(knowledge_base_id),
                    "document_id": str(document_id),
                    "storage_object_id": str(storage_object_id),
                    "version": 1,
                    "ordinal": 0,
                    "source_start": 0,
                    "source_end": len(evidence_text),
                    "retrieval_channels": ["keyword"],
                }
                node = RankedChunk(
                    node=SourceChunk(
                        node_id=str(chunk_id), text=evidence_text, metadata=source_metadata
                    ),
                    score=0.9,
                )

                class StubRetriever:
                    def __init__(self, *args: object, **kwargs: object) -> None:
                        pass

                    async def aretrieve(self, query: str) -> list[RankedChunk]:
                        return [] if query == "no evidence" else [node]

                monkeypatch.setattr(rag_endpoints, "WorkspaceHybridRetriever", StubRetriever)
                completion_calls: list[bool] = []

                async def complete(
                    messages: Sequence[ChatMessage],
                    *,
                    external_content_authorized: bool = False,
                    workspace_model: WorkspaceModel | None = None,
                ) -> ChatCompletion:
                    # This legacy synthetic workspace has no connected BYOK model.
                    assert workspace_model is None
                    completion_calls.append(external_content_authorized)
                    if not external_content_authorized:
                        raise LLMProviderError("external_provider_not_authorized")
                    content = (
                        f"Supported answer [{chunk_id}]"
                        if "invalid citation" not in messages[1].content
                        else "Unsupported answer [invented-citation]"
                    )
                    return ChatCompletion(
                        content=content,
                        provider="openai",
                        model="test-model",
                        input_tokens=7,
                        output_tokens=4,
                        latency_ms=12,
                        response_id="synthetic-response",
                    )

                monkeypatch.setattr(rag_endpoints, "complete_chat", complete)

                async def ask(query: str) -> dict[str, object]:
                    return await rag_endpoints.answer_conversation(
                        workspace_id,
                        conversation_id,
                        rag_endpoints.AnswerRequest(
                            query=query,
                            knowledge_base_ids=[knowledge_base_id],
                            strategy="keyword",
                        ),
                        context,
                        session,
                    )

                completed = await ask("supported question")
                abstained = await ask("no evidence")
                with pytest.raises(rag_endpoints.HTTPException) as citation_error:
                    await ask("invalid citation")
                assert citation_error.value.status_code == 502

                storage_object.metadata_ = {"external_llm_allowed": False}
                await session.commit()
                with pytest.raises(rag_endpoints.HTTPException) as authorization_error:
                    await ask("external content is denied")
                assert authorization_error.value.status_code == 403
                assert completion_calls == [True, True, False]

                conversation = await rag_endpoints.get_conversation(
                    workspace_id,
                    conversation_id,
                    context,
                    session,
                )
                turns = conversation["turns"]
                assert isinstance(turns, list)
                turn_items = cast(list[dict[str, object]], turns)
                assert [turn["status"] for turn in turn_items] == [
                    "completed",
                    "abstained",
                    "failed",
                    "failed",
                ]
                assert completed["answer"] == f"Supported answer [{chunk_id}]"
                assert completed["citations"] == [
                    {
                        "citation_id": str(chunk_id),
                        "source": source_metadata,
                    }
                ]
                assert (
                    abstained["answer"] == "I don't have enough evidence to answer that question."
                )
                assert abstained["citations"] == []
                persisted_runs = list(
                    (
                        await session.scalars(
                            select(RAGRun).where(RAGRun.conversation_id == conversation_id)
                        )
                    ).all()
                )
                assert len(persisted_runs) == 4
                assert persisted_runs[0].input_tokens == 7
                assert persisted_runs[2].error_type == "answer_contains_invalid_citation"
                assert persisted_runs[3].error_type == "external_provider_not_authorized"

                dataset_id, dataset_version_id = uuid4(), uuid4()
                dataset = Dataset(
                    id=dataset_id,
                    workspace_id=workspace_id,
                    name="RAG analytical acceptance",
                    dataset_type="tabular",
                    storage_layer="silver",
                    schema_definition={
                        "type": "object",
                        "properties": {
                            "team": {"type": "string"},
                            "amount": {"type": "integer"},
                        },
                    },
                    status="ready",
                )
                session.add(dataset)
                await session.flush()
                session.add(
                    DatasetVersion(
                        id=dataset_version_id,
                        workspace_id=workspace_id,
                        dataset_id=dataset_id,
                        version_number=1,
                        storage_uri="synthetic.parquet",
                        schema_definition=dataset.schema_definition,
                        profile_summary={},
                        checksum="d" * 64,
                        record_count=3,
                        size_bytes=128,
                        storage_layer="silver",
                        publication_status="COMMITTED",
                        object_count=1,
                        physical_size_bytes=128,
                        integrity_status="verified",
                    )
                )
                await session.flush()
                # PyArrow's installed distribution lacks usable static stubs.
                pa_module = cast(Any, pa)
                table = cast(
                    AnalyticalTable,
                    pa_module.Table.from_pylist(
                        [
                            {"team": "blue", "amount": 4},
                            {"team": "blue", "amount": 6},
                            {"team": "red", "amount": 3},
                        ]
                    ),
                )

                async def load_table(
                    _session: AsyncSession,
                    _workspace_id: UUID,
                    _version: object,
                ) -> AnalyticalTable:
                    return table

                monkeypatch.setattr(rag_endpoints, "load_dataset_table", load_table)
                analytical_request = rag_endpoints.AnalyticalRequest(
                    dataset_id=dataset_id,
                    query=AnalyticalQuery(
                        group_by=["team"],
                        aggregations=[
                            AnalyticalAggregation(function="sum", field="amount", alias="total")
                        ],
                    ),
                )
                analytical_result = await rag_endpoints.analytical_query(
                    workspace_id,
                    analytical_request,
                    context,
                    session,
                )
                analytical_items = analytical_result["items"]
                assert isinstance(analytical_items, list)
                assert {
                    row["team"]: row for row in cast(list[dict[str, object]], analytical_items)
                } == {
                    "blue": {"team": "blue", "total": 10},
                    "red": {"team": "red", "total": 3},
                }
                with pytest.raises(rag_endpoints.HTTPException) as dataset_scope_error:
                    await rag_endpoints.analytical_query(
                        uuid4(),
                        analytical_request,
                        context,
                        session,
                    )
                assert dataset_scope_error.value.status_code == 404
        finally:
            await transaction.rollback()
