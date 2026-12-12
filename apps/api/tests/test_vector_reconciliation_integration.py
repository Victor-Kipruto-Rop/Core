"""Live synchronization and orphan cleanup acceptance."""

import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Protocol, cast
from uuid import uuid4

import pytest
from platform_api.database.engine import engine
from platform_api.models.core import Workspace
from platform_api.models.storage import StorageConnection, StorageObject
from platform_api.models.vector import (
    IndexedChunk,
    IndexedDocument,
    IndexingJob,
    KnowledgeBase,
)
from platform_api.tasks import vector_indexing
from platform_api.vector.engine import QdrantIndex, point_id
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1"


class _CeleryConfig(Protocol):
    beat_schedule: object


class _CeleryApp(Protocol):
    conf: _CeleryConfig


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
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL and Qdrant.",
)
async def test_reconciliation_schedules_changes_and_removes_stale_points(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_connection() as connection:
        transaction = await connection.begin()
        workspace_id = uuid4()
        connection_id = uuid4()
        kb_id = uuid4()
        (
            changed_object_id,
            stale_object_id,
            deleted_object_id,
            retry_object_id,
            interrupted_object_id,
            missing_vector_object_id,
            healthy_object_id,
        ) = (
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
        )
        (
            changed_document_id,
            stale_document_id,
            deleted_document_id,
            retry_document_id,
            interrupted_document_id,
            missing_vector_document_id,
            healthy_document_id,
        ) = (
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
            uuid4(),
        )
        changed_hash, stale_hash, deleted_hash = "a" * 64, "c" * 64, "d" * 64
        retry_hash = "f" * 64
        interrupted_hash = "h" * 64
        collection = f"phase12-reconcile-{uuid4().hex}"
        qdrant = QdrantIndex()
        collection_created = False
        retry_job_id = uuid4()
        now = datetime.now(UTC)
        try:
            async with AsyncSession(
                bind=connection,
                expire_on_commit=False,
                join_transaction_mode="create_savepoint",
            ) as session:
                workspace = Workspace(
                    id=workspace_id,
                    name="Reconciliation acceptance",
                    slug=f"phase12-reconcile-{workspace_id.hex}",
                    status="active",
                    settings={},
                )
                storage_connection = StorageConnection(
                    id=connection_id,
                    workspace_id=workspace_id,
                    name=f"Reconciliation source {uuid4().hex}",
                    provider="s3",
                    bucket="phase12-reconciliation",
                    status="configured",
                    read_enabled=True,
                    write_enabled=True,
                )
                objects = [
                    StorageObject(
                        id=changed_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/changed.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256="b" * 64,
                        status="committed",
                        metadata_={},
                    ),
                    StorageObject(
                        id=stale_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/stale.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256=stale_hash,
                        status="committed",
                        metadata_={},
                    ),
                    StorageObject(
                        id=deleted_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/deleted.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256=deleted_hash,
                        status="deleted",
                        metadata_={},
                        deleted_at=now,
                    ),
                    StorageObject(
                        id=retry_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/retry.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256=retry_hash,
                        status="committed",
                        metadata_={},
                    ),
                    StorageObject(
                        id=interrupted_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/interrupted.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256=interrupted_hash,
                        status="committed",
                        metadata_={},
                    ),
                    StorageObject(
                        id=missing_vector_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/missing-vector.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256="i" * 64,
                        status="committed",
                        metadata_={},
                    ),
                    StorageObject(
                        id=healthy_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/healthy.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=1,
                        checksum_sha256="j" * 64,
                        status="committed",
                        metadata_={},
                    ),
                ]
                knowledge_base = KnowledgeBase(
                    id=kb_id,
                    workspace_id=workspace_id,
                    name="Reconciliation acceptance",
                    provider="openai",
                    model="text-embedding-3-small",
                    dimension=3,
                    collection=collection,
                )
                documents = [
                    IndexedDocument(
                        id=changed_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=changed_object_id,
                        content_hash=changed_hash,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=1,
                    ),
                    IndexedDocument(
                        id=stale_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=stale_object_id,
                        content_hash=stale_hash,
                        version=2,
                        status="completed",
                        chunk_count=1,
                        byte_size=1,
                    ),
                    IndexedDocument(
                        id=deleted_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=deleted_object_id,
                        content_hash=deleted_hash,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=1,
                    ),
                    IndexedDocument(
                        id=retry_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=retry_object_id,
                        content_hash="e" * 64,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=1,
                    ),
                    IndexedDocument(
                        id=interrupted_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=interrupted_object_id,
                        content_hash="g" * 64,
                        version=1,
                        status="indexing",
                        chunk_count=1,
                        byte_size=1,
                    ),
                    IndexedDocument(
                        id=missing_vector_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=missing_vector_object_id,
                        content_hash="i" * 64,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=1,
                    ),
                    IndexedDocument(
                        id=healthy_document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        storage_object_id=healthy_object_id,
                        content_hash="j" * 64,
                        version=2,
                        status="completed",
                        chunk_count=1,
                        byte_size=1,
                    ),
                ]
                session.add(workspace)
                await session.flush()
                session.add(storage_connection)
                await session.flush()
                session.add_all(objects)
                await session.flush()
                session.add(knowledge_base)
                await session.flush()
                session.add_all(documents)
                await session.flush()
                session.add(
                    IndexedChunk(
                        id=point_id(deleted_document_id, 1, 0),
                        workspace_id=workspace_id,
                        document_id=deleted_document_id,
                        version=1,
                        ordinal=0,
                        content_hash=deleted_hash,
                        text="deleted source chunk",
                        source_start=0,
                        source_end=20,
                    )
                )
                for version in (1, 2):
                    session.add(
                        IndexedChunk(
                            id=point_id(healthy_document_id, version, 0),
                            workspace_id=workspace_id,
                            document_id=healthy_document_id,
                            version=version,
                            ordinal=0,
                            content_hash="j" * 64,
                            text="healthy chunk",
                            source_start=0,
                            source_end=13,
                        )
                    )
                await session.commit()
                session.add(
                    IndexingJob(
                        id=retry_job_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        document_id=retry_document_id,
                        status="pending",
                        updated_at=now - timedelta(minutes=6),
                    )
                )
                interrupted_job_id = uuid4()
                session.add(
                    IndexingJob(
                        id=interrupted_job_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=kb_id,
                        document_id=interrupted_document_id,
                        status="indexing",
                        updated_at=now - timedelta(minutes=11),
                    )
                )
                await session.commit()

            await qdrant.ensure_collection(collection, 3)
            collection_created = True
            point_payloads = [
                (changed_document_id, 1),
                (changed_document_id, 2),
                (stale_document_id, 1),
                (deleted_document_id, 1),
                (retry_document_id, 1),
                (healthy_document_id, 2),
            ] + [(uuid4(), 1) for _ in range(995)]
            await qdrant.upsert(
                collection,
                [
                    {
                        "id": str(point_id(document_id, version, 0)),
                        "vector": [1.0, 0.1, 0.25],
                        "payload": {
                            "workspace_id": str(workspace_id),
                            "document_id": str(document_id),
                            "version": version,
                        },
                    }
                    for document_id, version in point_payloads
                ],
            )
            sent_tasks: list[tuple[str, list[str]]] = []

            def capture_task(task_name: str, args: list[str]) -> None:
                sent_tasks.append((task_name, args))

            def isolated_session() -> AsyncSession:
                return AsyncSession(
                    bind=connection,
                    expire_on_commit=False,
                    join_transaction_mode="create_savepoint",
                )

            session_factory: Callable[[], AsyncSession] = isolated_session
            monkeypatch.setattr(vector_indexing, "SessionFactory", session_factory)
            monkeypatch.setattr(vector_indexing.celery_app, "send_task", capture_task)
            celery_app = cast(_CeleryApp, vector_indexing.celery_app)
            beat_schedule_obj = celery_app.conf.beat_schedule
            assert isinstance(beat_schedule_obj, dict)
            schedule_obj = cast(dict[str, object], beat_schedule_obj).get(
                "reconcile-vector-indexes"
            )
            assert isinstance(schedule_obj, dict)
            assert cast(dict[str, object], schedule_obj).get("schedule") == 900.0

            await vector_indexing.run_vector_reconciliation(kb_id)
            await vector_indexing.run_vector_reconciliation(kb_id)

            assert len(sent_tasks) == 5
            assert all(
                task_name == "platform_api.tasks.vector_indexing.index_document"
                for task_name, _ in sent_tasks
            )
            async with AsyncSession(
                bind=connection,
                expire_on_commit=False,
                join_transaction_mode="create_savepoint",
            ) as session:
                jobs = list(
                    (
                        await session.scalars(
                            select(IndexingJob).where(IndexingJob.knowledge_base_id == kb_id)
                        )
                    ).all()
                )
                changed_document = await session.get(IndexedDocument, changed_document_id)
                deleted_document = await session.get(IndexedDocument, deleted_document_id)
                interrupted_document = await session.get(IndexedDocument, interrupted_document_id)
                deleted_chunks = list(
                    (
                        await session.scalars(
                            select(IndexedChunk).where(
                                IndexedChunk.document_id == deleted_document_id
                            )
                        )
                    ).all()
                )
                healthy_chunks = list(
                    (
                        await session.scalars(
                            select(IndexedChunk).where(
                                IndexedChunk.document_id == healthy_document_id
                            )
                        )
                    ).all()
                )
                assert len(jobs) == 6
                assert {job.document_id for job in jobs} == {
                    changed_document_id,
                    stale_document_id,
                    retry_document_id,
                    interrupted_document_id,
                    missing_vector_document_id,
                }
                failed_interrupted_job = next(
                    job
                    for job in jobs
                    if job.document_id == interrupted_document_id and job.status == "failed"
                )
                assert failed_interrupted_job.error_type == "worker_interrupted"
                pending_jobs = [job for job in jobs if job.status == "pending"]
                assert len(pending_jobs) == 5
                assert {args[0] for _, args in sent_tasks} == {str(job.id) for job in pending_jobs}
                assert changed_document is not None
                assert changed_document.status == "completed"
                assert deleted_document is not None
                assert deleted_document.status == "source_deleted"
                assert deleted_document.chunk_count == 0
                assert deleted_chunks == []
                assert [chunk.version for chunk in healthy_chunks] == [2]
                assert interrupted_document is not None
                assert interrupted_document.status == "completed"

            assert await qdrant.count_points(collection) == 4
            page = await qdrant.scroll_points(collection, None, limit=10)
            result = page.get("result")
            assert isinstance(result, dict)
            points = cast(dict[str, object], result).get("points")
            assert isinstance(points, list)
            point_items = cast(list[object], points)
            restored_point_ids: set[str] = set()
            for point in point_items:
                assert isinstance(point, dict)
                point_id_value = cast(dict[str, object], point).get("id")
                assert isinstance(point_id_value, str)
                restored_point_ids.add(point_id_value)
            assert restored_point_ids == {
                str(point_id(changed_document_id, 1, 0)),
                str(point_id(changed_document_id, 2, 0)),
                str(point_id(retry_document_id, 1, 0)),
                str(point_id(healthy_document_id, 2, 0)),
            }
        finally:
            if collection_created:
                await qdrant.delete_collection(collection)
            await transaction.rollback()
