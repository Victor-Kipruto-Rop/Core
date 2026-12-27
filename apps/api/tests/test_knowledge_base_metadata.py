"""Metadata lifecycle contracts for workspace knowledge bases."""

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException, Request
from platform_api.api.v1.endpoints import knowledge_bases
from platform_api.api.v1.endpoints.knowledge_bases import (
    DocumentGrantUpdate,
    EmbeddingQuotaUpdate,
    IndexRequest,
    KnowledgeBaseCreate,
    KnowledgeBaseUpdate,
    SearchQuery,
    VectorModelMigrationCreate,
    _active_model_migration,
    _kb,
    cancel_job,
    create_index_snapshot,
    create_knowledge_base,
    delete_indexed_document,
    delete_knowledge_base,
    get_embedding_usage,
    get_index_stats,
    list_chunks,
    list_document_grants,
    list_documents,
    list_index_snapshots,
    list_jobs,
    list_knowledge_bases,
    list_vector_model_migrations,
    replace_document_grants,
    restore_index_snapshot,
    retry_job,
    search_knowledge_base,
    start_indexing,
    start_vector_model_migration,
    update_embedding_quota,
    update_knowledge_base,
)
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.vector import (
    IndexingJob,
    IndexSnapshot,
    KnowledgeBase,
    VectorModelMigration,
)
from platform_api.vector.engine import VectorOperationError
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession


def _context(workspace_id: UUID) -> WorkspaceContext:
    return cast(
        WorkspaceContext,
        SimpleNamespace(
            workspace=SimpleNamespace(id=workspace_id),
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            permissions=frozenset(),
            correlation_id="knowledge-base-test",
        ),
    )


def _request() -> Request:
    return cast(
        Request,
        SimpleNamespace(state=SimpleNamespace(correlation_id="knowledge-base-test")),
    )


def _knowledge_base(workspace_id: UUID) -> KnowledgeBase:
    return KnowledgeBase(
        id=uuid4(),
        workspace_id=workspace_id,
        name="Research",
        description="Workspace documents",
        status="active",
        provider="ollama",
        model="nomic-embed-text",
        dimension=768,
        cost_per_million_tokens_micros=0,
        external_embedding_authorized=False,
        chunk_size=800,
        chunk_overlap=100,
        chunking_strategy="fixed",
        semantic_similarity_threshold=0.72,
        collection=f"core_kb_{uuid4().hex}",
        created_at=datetime.now(UTC),
    )


def test_knowledge_base_creation_validates_chunking_and_external_providers() -> None:
    payload = KnowledgeBaseCreate(
        name="  Research  ",
        provider="ollama",
        model="nomic-embed-text",
        dimension=768,
        chunk_size=500,
        chunk_overlap=100,
    )
    assert payload.name == "  Research  "
    with pytest.raises(ValidationError, match="chunk_overlap"):
        KnowledgeBaseCreate(
            name="Research",
            provider="ollama",
            model="nomic-embed-text",
            dimension=768,
            chunk_size=100,
            chunk_overlap=100,
        )
    with pytest.raises(ValidationError, match="explicit external-data authorization"):
        KnowledgeBaseCreate(
            name="Research",
            provider="openai",
            model="text-embedding-3-small",
            dimension=1536,
        )


@pytest.mark.asyncio
async def test_knowledge_base_loaders_enforce_workspace_and_missing_state() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    session = cast(AsyncSession, SimpleNamespace(scalar=AsyncMock(return_value=kb)))

    assert await _kb(session, workspace_id, kb.id) is kb
    migration = SimpleNamespace(status="building")
    session.scalar.side_effect = [None, migration]
    with pytest.raises(HTTPException) as error:
        await _kb(session, workspace_id, kb.id, for_update=True)
    assert error.value.status_code == 404
    assert await _active_model_migration(session, kb.id) is migration


@pytest.mark.asyncio
async def test_knowledge_base_list_returns_workspace_pagination() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    rows = MagicMock()
    rows.scalars.return_value.all.return_value = [kb]
    session = cast(
        AsyncSession,
        SimpleNamespace(scalar=AsyncMock(return_value=1), execute=AsyncMock(return_value=rows)),
    )

    response = await list_knowledge_bases(workspace_id, 10, 5, None, session)

    assert response["total"] == 1
    assert response["limit"] == 10
    assert response["offset"] == 5
    assert response["items"][0]["id"] == kb.id


@pytest.mark.asyncio
async def test_knowledge_base_create_and_update_persist_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    ctx = _context(workspace_id)
    added: list[object] = []

    class Index:
        async def ensure_collection(self, _collection: str, _dimension: int) -> None:
            return None

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            add=added.append,
            commit=AsyncMock(),
            rollback=AsyncMock(),
            scalar=AsyncMock(),
        ),
    )
    body = KnowledgeBaseCreate(
        name=" Research ",
        provider="ollama",
        model="nomic-embed-text",
        dimension=768,
    )

    created = await create_knowledge_base(workspace_id, body, _request(), ctx, session)
    kb = next(item for item in added if isinstance(item, KnowledgeBase))
    assert created["name"] == "Research"
    assert kb.cost_per_million_tokens_micros == 0

    session.scalar.side_effect = [kb, None]
    updated = await update_knowledge_base(
        workspace_id,
        kb.id,
        KnowledgeBaseUpdate(description="Updated"),
        _request(),
        ctx,
        session,
    )
    assert updated["description"] == "Updated"
    assert session.commit.await_count == 2


@pytest.mark.asyncio
async def test_knowledge_base_operations_surface_vector_failures(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    ctx = _context(workspace_id)

    class UnavailableIndex:
        async def ensure_collection(self, _collection: str, _dimension: int) -> None:
            raise VectorOperationError("vector_store_unavailable")

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", UnavailableIndex)
    session = cast(AsyncSession, SimpleNamespace(add=Mock(), rollback=AsyncMock()))
    body = KnowledgeBaseCreate(
        name="Research",
        provider="ollama",
        model="nomic-embed-text",
        dimension=768,
    )

    with pytest.raises(HTTPException) as error:
        await create_knowledge_base(workspace_id, body, _request(), ctx, session)
    assert error.value.status_code == 503
    session.rollback.assert_awaited_once()


@pytest.mark.asyncio
async def test_knowledge_base_update_blocks_during_active_migration() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, SimpleNamespace(status="building")]),
            add=Mock(),
            commit=AsyncMock(),
        ),
    )

    with pytest.raises(HTTPException) as error:
        await update_knowledge_base(
            workspace_id,
            kb.id,
            KnowledgeBaseUpdate(name="New name"),
            _request(),
            _context(workspace_id),
            session,
        )
    assert error.value.status_code == 409
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_document_lists_chunks_and_grants_return_only_requested_metadata() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    owner_id = uuid4()
    document = SimpleNamespace(
        id=uuid4(),
        storage_object_id=uuid4(),
        status="completed",
        version=3,
        chunk_count=1,
        owner_user_id=owner_id,
    )
    job = SimpleNamespace(
        id=uuid4(),
        document_id=document.id,
        status="completed",
        processed_chunks=1,
        total_chunks=1,
        error_type=None,
    )
    chunk = SimpleNamespace(
        id=uuid4(),
        ordinal=0,
        text="indexed text",
        source_start=0,
        source_end=12,
    )

    def result(rows: list[object]) -> MagicMock:
        value = MagicMock()
        value.scalars.return_value.all.return_value = rows
        return value

    ctx = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=owner_id),
            permissions=frozenset(),
        ),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, kb, document, document]),
            execute=AsyncMock(
                side_effect=[
                    result([document]),
                    result([job]),
                    result([chunk]),
                ]
            ),
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[owner_id]))),
        ),
    )

    documents = await list_documents(workspace_id, kb.id, ctx, session)
    jobs = await list_jobs(workspace_id, kb.id, ctx, session)
    chunks = await list_chunks(workspace_id, kb.id, document.id, ctx, session)
    grants = await list_document_grants(workspace_id, kb.id, document.id, ctx, session)

    assert documents["items"][0]["can_manage_access"] is True
    assert jobs["items"][0]["processed_chunks"] == 1
    assert chunks["items"][0]["text"] == "indexed text"
    assert grants == {"owner_user_id": owner_id, "user_ids": [owner_id]}


@pytest.mark.asyncio
async def test_usage_quota_and_index_stats_use_workspace_access(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    workspace = SimpleNamespace(
        settings={
            "embedding_quota": {
                "monthly_token_limit": 500,
                "monthly_budget_micros": 9_000,
            }
        }
    )
    usage = SimpleNamespace(
        provider="ollama",
        model="nomic-embed-text",
        input_tokens=12,
        cost_micros=0,
        status="completed",
        error_type=None,
        created_at=datetime.now(UTC),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, 12, 0, kb, kb]),
            get=AsyncMock(return_value=workspace),
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[usage]))),
        ),
    )

    class Index:
        async def count_points(self, _collection: str, point_filter: object = None) -> int:
            assert isinstance(point_filter, dict)
            return 7

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    ctx = _context(workspace_id)
    usage_result = await get_embedding_usage(workspace_id, kb.id, ctx, session)
    stats_context = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=uuid4()),
            permissions=frozenset(),
        ),
    )
    stats = await get_index_stats(workspace_id, kb.id, stats_context, session)

    assert usage_result["quota"] == {
        "monthly_token_limit": 500,
        "monthly_budget_micros": 9_000,
    }
    assert usage_result["month_to_date"]["estimated_input_tokens"] == 12
    assert usage_result["items"][0]["provider"] == "ollama"
    assert stats["point_count"] == 7

    no_membership_context = cast(
        WorkspaceContext,
        SimpleNamespace(membership=None, permissions=frozenset()),
    )
    no_membership_session = cast(
        AsyncSession,
        SimpleNamespace(scalar=AsyncMock(return_value=kb)),
    )
    stats = await get_index_stats(workspace_id, kb.id, no_membership_context, no_membership_session)
    assert stats["point_count"] == 0


@pytest.mark.asyncio
async def test_manager_index_stats_reports_count_and_vector_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    filters: list[object] = []

    class Index:
        async def count_points(self, _collection: str, point_filter: object = None) -> int:
            filters.append(point_filter)
            if len(filters) == 1:
                return 9
            raise VectorOperationError("vector_store_unavailable")

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    context = cast(
        WorkspaceContext,
        SimpleNamespace(membership=None, permissions=frozenset({"members.update"})),
    )
    session = cast(AsyncSession, SimpleNamespace(scalar=AsyncMock(return_value=kb)))

    stats = await get_index_stats(workspace_id, kb.id, context, session)
    assert stats["point_count"] == 9
    with pytest.raises(HTTPException) as error:
        await get_index_stats(workspace_id, kb.id, context, session)

    assert error.value.status_code == 503
    assert len(filters) == 2


@pytest.mark.asyncio
async def test_snapshot_lifecycle_and_grant_replacement(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    ctx = _context(workspace_id)
    added: list[object] = []
    snapshot = IndexSnapshot(
        id=uuid4(),
        workspace_id=workspace_id,
        knowledge_base_id=kb.id,
        snapshot_name="snapshot-1",
        point_count=4,
        size_bytes=100,
        checksum="sha256:abc",
        created_at=datetime.now(UTC),
    )

    class Index:
        async def count_points(self, _collection: str) -> int:
            return 4

        async def create_snapshot(self, _collection: str) -> dict[str, object]:
            return {"name": "snapshot-1", "size": 100, "checksum": "sha256:abc"}

        async def restore_snapshot(
            self, _collection: str, _name: str, _checksum: str | None
        ) -> None:
            return None

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)

    def add(item: object) -> None:
        added.append(item)
        if isinstance(item, IndexSnapshot):
            item.id = snapshot.id

    create_session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None]),
            add=Mock(side_effect=add),
            commit=AsyncMock(),
        ),
    )
    created = await create_index_snapshot(workspace_id, kb.id, _request(), ctx, create_session)
    assert created["snapshot_name"] == "snapshot-1"
    assert created["point_count"] == 4
    listed_session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=kb),
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[snapshot]))),
        ),
    )
    assert (await list_index_snapshots(workspace_id, kb.id, ctx, listed_session))["items"][0][
        "checksum"
    ] == "sha256:abc"

    restore_session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, snapshot, None, None]),
            add=Mock(),
            commit=AsyncMock(),
        ),
    )
    restored = await restore_index_snapshot(
        workspace_id, kb.id, snapshot.id, _request(), ctx, restore_session
    )
    assert restored["restored_point_count"] == 4
    assert restore_session.commit.await_count == 1


@pytest.mark.asyncio
async def test_search_filters_stale_and_malformed_vector_hits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    current_document_id = uuid4()
    stale_document_id = uuid4()

    class Index:
        async def search(self, *_args: object) -> dict[str, object]:
            return {
                "result": [
                    {
                        "payload": {
                            "document_id": str(current_document_id),
                            "version": 3,
                        },
                        "score": 0.9,
                    },
                    {
                        "payload": {
                            "document_id": str(stale_document_id),
                            "version": 2,
                        },
                        "score": 0.8,
                    },
                    {
                        "payload": {"document_id": "not-a-uuid", "version": 1},
                        "score": 0.9,
                    },
                ]
            }

    async def embed(*_args: object, **_kwargs: object) -> list[list[float]]:
        return [[0.1, 0.2]]

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    monkeypatch.setattr(knowledge_bases, "embed_with_quota", embed)
    monkeypatch.setattr(knowledge_bases, "embedding_configuration", lambda _kb: object())
    monkeypatch.setattr(knowledge_bases, "embedding_provider_is_authorized", lambda *_args: True)
    rows = MagicMock()
    rows.scalars.return_value.all.return_value = [
        SimpleNamespace(id=current_document_id, version=3)
    ]
    session = cast(
        AsyncSession,
        SimpleNamespace(scalar=AsyncMock(return_value=kb), execute=AsyncMock(return_value=rows)),
    )
    result = await search_knowledge_base(
        workspace_id,
        kb.id,
        SearchQuery(query="research", score_threshold=0.5),
        _context(workspace_id),
        session,
    )

    assert len(result["items"]) == 1
    assert result["items"][0]["payload"]["document_id"] == str(current_document_id)


@pytest.mark.asyncio
async def test_quota_update_requires_manager_permission() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    denied = cast(WorkspaceContext, SimpleNamespace(permissions=frozenset()))
    session = cast(
        AsyncSession,
        SimpleNamespace(scalar=AsyncMock(return_value=kb), commit=AsyncMock()),
    )
    with pytest.raises(HTTPException) as error:
        await update_embedding_quota(
            workspace_id,
            kb.id,
            EmbeddingQuotaUpdate(monthly_token_limit=100, monthly_budget_micros=500),
            _request(),
            denied,
            session,
        )
    assert error.value.status_code == 403
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_document_grant_replacement_rejects_duplicate_users() -> None:
    workspace_id = uuid4()
    kb_id = uuid4()
    owner_id = uuid4()
    document = SimpleNamespace(id=uuid4(), owner_user_id=owner_id)
    ctx = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=owner_id),
            permissions=frozenset(),
        ),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=document),
            commit=AsyncMock(),
        ),
    )
    with pytest.raises(HTTPException) as error:
        await replace_document_grants(
            workspace_id,
            kb_id,
            document.id,
            DocumentGrantUpdate(user_ids=[owner_id, owner_id]),
            _request(),
            ctx,
            session,
        )
    assert error.value.status_code == 422
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_start_indexing_creates_and_queues_a_job(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    storage_object = SimpleNamespace(id=uuid4(), byte_size=1024)
    ctx = _context(workspace_id)
    added: list[object] = []

    def add(row: object) -> None:
        added.append(row)
        if isinstance(row, IndexingJob):
            row.status = "pending"

    send_task = Mock()
    monkeypatch.setattr(knowledge_bases.celery_app, "send_task", send_task)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None, storage_object, None, None]),
            add=Mock(side_effect=add),
            commit=AsyncMock(),
        ),
    )

    response = await start_indexing(
        workspace_id,
        kb.id,
        IndexRequest(storage_object_id=storage_object.id),
        _request(),
        ctx,
        session,
    )

    job = next(row for row in added if isinstance(row, IndexingJob))
    assert response == {"job_id": job.id, "status": "pending"}
    send_task.assert_called_once_with(
        "platform_api.tasks.vector_indexing.index_document",
        args=[str(job.id)],
        ignore_result=True,
        retry=False,
    )


@pytest.mark.asyncio
async def test_retry_and_cancel_job_enforce_document_owner(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    ctx = _context(workspace_id)
    document = SimpleNamespace(id=uuid4(), owner_user_id=ctx.membership.user_id)
    retryable = SimpleNamespace(id=uuid4(), document_id=document.id, status="failed")
    send_task = Mock()
    monkeypatch.setattr(knowledge_bases.celery_app, "send_task", send_task)
    retry_session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None, retryable]),
            get=AsyncMock(return_value=document),
            commit=AsyncMock(),
        ),
    )

    retried = await retry_job(
        workspace_id,
        kb.id,
        retryable.id,
        ctx,
        retry_session,
    )
    assert retried == {"job_id": retryable.id, "status": "pending"}
    send_task.assert_called_once()

    cancellable = SimpleNamespace(
        id=uuid4(),
        document_id=document.id,
        status="embedding",
        finished_at=None,
    )
    cancel_session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=cancellable),
            get=AsyncMock(return_value=document),
            commit=AsyncMock(),
        ),
    )
    cancelled = await cancel_job(
        workspace_id,
        kb.id,
        cancellable.id,
        ctx,
        cancel_session,
    )
    assert cancelled == {"job_id": cancellable.id, "status": "cancelled"}
    assert cancellable.finished_at is not None


@pytest.mark.asyncio
async def test_model_migration_is_persisted_and_dispatched(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    ctx = _context(workspace_id)
    added: list[object] = []
    send_task = Mock()
    monkeypatch.setattr(knowledge_bases.celery_app, "send_task", send_task)
    monkeypatch.setattr(
        knowledge_bases,
        "get_settings",
        lambda: SimpleNamespace(embedding_ollama_url="http://ollama:11434"),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None, None]),
            add=added.append,
            commit=AsyncMock(),
        ),
    )

    response = await start_vector_model_migration(
        workspace_id,
        kb.id,
        VectorModelMigrationCreate(
            provider="ollama",
            model="mxbai-embed-large",
            dimension=1024,
        ),
        _request(),
        ctx,
        session,
    )

    migration = next(row for row in added if isinstance(row, VectorModelMigration))
    assert response["status"] == "pending"
    assert response["target_model"] == "mxbai-embed-large"
    assert migration.target_cost_per_million_tokens_micros == 0
    send_task.assert_called_once_with(
        "platform_api.tasks.vector_migration.migrate_vector_model",
        args=[str(migration.id)],
    )


@pytest.mark.asyncio
async def test_document_grant_replacement_updates_vector_access(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    owner_id = uuid4()
    granted_user_id = uuid4()
    document = SimpleNamespace(id=uuid4(), owner_user_id=owner_id)
    ctx = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=owner_id),
            principal=SimpleNamespace(principal_type="user"),
            permissions=frozenset(),
            correlation_id="knowledge-base-test",
        ),
    )
    access_updates: list[tuple[object, ...]] = []
    added_grants: list[object] = []

    class Index:
        async def set_document_access(self, *args: object) -> None:
            access_updates.append(args)

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[document, kb, None]),
            scalars=AsyncMock(
                return_value=SimpleNamespace(all=Mock(return_value=[granted_user_id]))
            ),
            execute=AsyncMock(),
            add=Mock(),
            add_all=Mock(side_effect=lambda rows: added_grants.extend(rows)),
            flush=AsyncMock(),
            commit=AsyncMock(),
            rollback=AsyncMock(),
        ),
    )

    response = await replace_document_grants(
        workspace_id,
        kb.id,
        document.id,
        DocumentGrantUpdate(user_ids=[granted_user_id]),
        _request(),
        ctx,
        session,
    )

    assert response == {"owner_user_id": owner_id, "user_ids": [granted_user_id]}
    assert len(added_grants) == 1
    assert added_grants[0].user_id == granted_user_id
    assert access_updates == [(kb.collection, document.id, owner_id, [granted_user_id])]
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_delete_knowledge_base_waits_for_jobs_and_removes_collection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    ctx = _context(workspace_id)
    deleted_collections: list[str] = []

    class Index:
        async def delete_collection(self, collection: str) -> None:
            deleted_collections.append(collection)

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None, None, None]),
            add=Mock(),
            delete=AsyncMock(),
            commit=AsyncMock(),
        ),
    )

    await delete_knowledge_base(workspace_id, kb.id, _request(), ctx, session)

    assert deleted_collections == [kb.collection]
    session.delete.assert_awaited_once_with(kb)
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_quota_update_persists_workspace_limits() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    workspace = SimpleNamespace(settings={"retained_setting": True})
    context = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            permissions=frozenset({"members.update"}),
            correlation_id="knowledge-base-test",
        ),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, workspace]),
            add=Mock(),
            commit=AsyncMock(),
        ),
    )

    response = await update_embedding_quota(
        workspace_id,
        kb.id,
        EmbeddingQuotaUpdate(monthly_token_limit=1_000, monthly_budget_micros=5_000),
        _request(),
        context,
        session,
    )

    assert response["quota"]["monthly_token_limit"] == 1_000
    assert workspace.settings == {
        "retained_setting": True,
        "embedding_quota": {
            "monthly_token_limit": 1_000,
            "monthly_budget_micros": 5_000,
        },
    }
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_delete_indexed_document_removes_vector_document(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    context = _context(workspace_id)
    document = SimpleNamespace(
        id=uuid4(),
        owner_user_id=context.membership.user_id,
    )
    deleted: list[tuple[str, UUID]] = []

    class Index:
        async def delete_document(self, collection: str, document_id: UUID) -> None:
            deleted.append((collection, document_id))

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, document, None, None]),
            delete=AsyncMock(),
            commit=AsyncMock(),
        ),
    )

    await delete_indexed_document(
        workspace_id,
        kb.id,
        document.id,
        context,
        session,
    )

    assert deleted == [(kb.collection, document.id)]
    session.delete.assert_awaited_once_with(document)
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_list_model_migrations_serializes_migration_status() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    migration = SimpleNamespace(
        id=uuid4(),
        knowledge_base_id=kb.id,
        source_collection=kb.collection,
        target_provider="ollama",
        target_model="mxbai-embed-large",
        target_dimension=1024,
        status="completed",
        total_points=12,
        processed_points=12,
        error_type=None,
        cleanup_status="pending",
        created_at=datetime.now(UTC),
        started_at=datetime.now(UTC),
        completed_at=datetime.now(UTC),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(return_value=kb),
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[migration]))),
        ),
    )

    response = await list_vector_model_migrations(
        workspace_id, kb.id, _context(workspace_id), session
    )

    assert response["items"][0]["status"] == "completed"
    assert response["items"][0]["processed_points"] == 12
    assert response["items"][0]["cleanup_status"] == "pending"


@pytest.mark.asyncio
async def test_start_indexing_returns_an_existing_active_job() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    owner_id = uuid4()
    storage_object = SimpleNamespace(id=uuid4(), byte_size=1024)
    document = SimpleNamespace(id=uuid4(), owner_user_id=owner_id)
    active_job = SimpleNamespace(id=uuid4(), status="embedding", error_type=None)
    context = cast(
        WorkspaceContext,
        SimpleNamespace(membership=SimpleNamespace(user_id=owner_id), permissions=frozenset()),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None, storage_object, document, active_job]),
            add=Mock(),
            commit=AsyncMock(),
        ),
    )

    response = await start_indexing(
        workspace_id,
        kb.id,
        IndexRequest(storage_object_id=storage_object.id),
        _request(),
        context,
        session,
    )

    assert response == {"job_id": active_job.id, "status": "embedding", "error_type": None}
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_duplicate_knowledge_base_name_cleans_up_new_collection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    deleted_collections: list[str] = []

    class Index:
        async def ensure_collection(self, _collection: str, _dimension: int) -> None:
            return None

        async def delete_collection(self, collection: str) -> None:
            deleted_collections.append(collection)

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", Index)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            add=Mock(),
            commit=AsyncMock(side_effect=IntegrityError("insert", {}, RuntimeError("duplicate"))),
            rollback=AsyncMock(),
        ),
    )
    body = KnowledgeBaseCreate(
        name="Research",
        provider="ollama",
        model="nomic-embed-text",
        dimension=768,
    )

    with pytest.raises(HTTPException) as error:
        await create_knowledge_base(
            workspace_id,
            body,
            _request(),
            _context(workspace_id),
            session,
        )

    assert error.value.status_code == 409
    assert len(deleted_collections) == 1
    session.rollback.assert_awaited_once()


@pytest.mark.asyncio
async def test_delete_knowledge_base_rejects_pending_work_and_cleanup() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    ctx = _context(workspace_id)
    sessions = [
        cast(
            AsyncSession,
            SimpleNamespace(scalar=AsyncMock(side_effect=[kb, SimpleNamespace(id=uuid4())])),
        ),
        cast(AsyncSession, SimpleNamespace(scalar=AsyncMock(side_effect=[kb, None, uuid4()]))),
        cast(
            AsyncSession,
            SimpleNamespace(scalar=AsyncMock(side_effect=[kb, None, None, uuid4()])),
        ),
    ]

    for session in sessions:
        with pytest.raises(HTTPException) as error:
            await delete_knowledge_base(workspace_id, kb.id, _request(), ctx, session)
        assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_document_deletion_surfaces_vector_store_unavailability(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    context = _context(workspace_id)
    document = SimpleNamespace(id=uuid4(), owner_user_id=context.membership.user_id)

    class UnavailableIndex:
        async def delete_document(self, _collection: str, _document_id: UUID) -> None:
            raise VectorOperationError("vector_store_unavailable")

    monkeypatch.setattr(knowledge_bases, "QdrantIndex", UnavailableIndex)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, document, None, None]),
            delete=AsyncMock(),
            commit=AsyncMock(),
        ),
    )

    with pytest.raises(HTTPException) as error:
        await delete_indexed_document(
            workspace_id,
            kb.id,
            document.id,
            context,
            session,
        )

    assert error.value.status_code == 503
    session.delete.assert_not_awaited()
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_knowledge_base_update_rolls_back_duplicate_name_conflict() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[kb, None]),
            add=Mock(),
            commit=AsyncMock(side_effect=IntegrityError("update", {}, RuntimeError("duplicate"))),
            rollback=AsyncMock(),
        ),
    )

    with pytest.raises(HTTPException) as error:
        await update_knowledge_base(
            workspace_id,
            kb.id,
            KnowledgeBaseUpdate(name="Duplicate"),
            _request(),
            _context(workspace_id),
            session,
        )

    assert error.value.status_code == 409
    session.rollback.assert_awaited_once()


@pytest.mark.asyncio
async def test_document_grant_listing_rejects_non_owner() -> None:
    workspace_id = uuid4()
    kb_id = uuid4()
    document = SimpleNamespace(id=uuid4(), owner_user_id=uuid4())
    context = cast(
        WorkspaceContext,
        SimpleNamespace(
            membership=SimpleNamespace(user_id=uuid4()),
            permissions=frozenset(),
        ),
    )
    session = cast(AsyncSession, SimpleNamespace(scalar=AsyncMock(return_value=document)))

    with pytest.raises(HTTPException) as error:
        await list_document_grants(workspace_id, kb_id, document.id, context, session)

    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_embedding_usage_requires_an_existing_workspace() -> None:
    workspace_id = uuid4()
    kb = _knowledge_base(workspace_id)
    session = cast(
        AsyncSession,
        SimpleNamespace(scalar=AsyncMock(return_value=kb), get=AsyncMock(return_value=None)),
    )

    with pytest.raises(HTTPException) as error:
        await get_embedding_usage(workspace_id, kb.id, _context(workspace_id), session)

    assert error.value.status_code == 404
