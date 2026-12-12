"""Live worker recovery acceptance with synthetic storage and embeddings."""

import hashlib
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from uuid import UUID, uuid4

import pytest
from platform_api.database.engine import SessionFactory, engine
from platform_api.models.core import Workspace
from platform_api.models.storage import StorageConnection, StorageObject
from platform_api.models.vector import IndexedChunk, IndexedDocument, IndexingJob, KnowledgeBase
from platform_api.storage.providers import StorageSettings
from platform_api.tasks import vector_indexing
from platform_api.vector.engine import QdrantIndex, VectorOperationError, point_id
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1"
_CONTENT = b"synthetic worker-recovery source"
_TEXT = "token " * 600


@dataclass(frozen=True)
class _Scenario:
    workspace_id: UUID
    connection_id: UUID
    storage_object_id: UUID
    knowledge_base_id: UUID
    document_id: UUID
    job_id: UUID
    collection: str


@asynccontextmanager
async def _isolated_engine() -> AsyncIterator[None]:
    await engine.dispose()
    try:
        yield
    finally:
        await engine.dispose()


async def _create_scenario(*, with_previous_version: bool = False) -> _Scenario:
    scenario = _Scenario(
        workspace_id=uuid4(),
        connection_id=uuid4(),
        storage_object_id=uuid4(),
        knowledge_base_id=uuid4(),
        document_id=uuid4(),
        job_id=uuid4(),
        collection=f"phase12-recovery-{uuid4().hex}",
    )
    async with SessionFactory() as session:
        session.add(
            Workspace(
                id=scenario.workspace_id,
                name="Vector recovery acceptance",
                slug=f"phase12-recovery-{scenario.workspace_id.hex}",
                status="active",
                settings={},
            )
        )
        await session.flush()
        session.add(
            StorageConnection(
                id=scenario.connection_id,
                workspace_id=scenario.workspace_id,
                name=f"Recovery source {uuid4().hex}",
                provider="aws_s3",
                region="us-east-1",
                bucket="phase12-recovery",
                status="configured",
                read_enabled=True,
                write_enabled=True,
            )
        )
        await session.flush()
        session.add(
            StorageObject(
                id=scenario.storage_object_id,
                workspace_id=scenario.workspace_id,
                connection_id=scenario.connection_id,
                object_key=f"workspaces/{scenario.workspace_id}/recovery.txt",
                storage_layer="documents",
                content_type="text/plain",
                byte_size=len(_CONTENT),
                checksum_sha256=hashlib.sha256(_CONTENT).hexdigest(),
                status="committed",
                metadata_={"external_embedding_allowed": True},
            )
        )
        await session.flush()
        session.add(
            KnowledgeBase(
                id=scenario.knowledge_base_id,
                workspace_id=scenario.workspace_id,
                name="Worker recovery acceptance",
                provider="openai",
                model="text-embedding-3-small",
                dimension=3,
                external_embedding_authorized=True,
                chunk_size=32,
                chunk_overlap=0,
                collection=scenario.collection,
            )
        )
        await session.flush()
        session.add(
            IndexedDocument(
                id=scenario.document_id,
                workspace_id=scenario.workspace_id,
                knowledge_base_id=scenario.knowledge_base_id,
                storage_object_id=scenario.storage_object_id,
                content_hash="0" * 64 if with_previous_version else None,
                version=1 if with_previous_version else 0,
                status="completed" if with_previous_version else "pending",
                chunk_count=1 if with_previous_version else 0,
                byte_size=1 if with_previous_version else 0,
            )
        )
        await session.flush()
        session.add(
            IndexingJob(
                id=scenario.job_id,
                workspace_id=scenario.workspace_id,
                knowledge_base_id=scenario.knowledge_base_id,
                document_id=scenario.document_id,
                status="pending",
            )
        )
        if with_previous_version:
            session.add(
                IndexedChunk(
                    id=point_id(scenario.document_id, 1, 0),
                    workspace_id=scenario.workspace_id,
                    document_id=scenario.document_id,
                    version=1,
                    ordinal=0,
                    content_hash="1" * 64,
                    text="previous committed document",
                    source_start=0,
                    source_end=28,
                )
            )
        await session.commit()
    return scenario


async def _remove_scenario(scenario: _Scenario) -> None:
    async with SessionFactory() as session:
        await session.execute(delete(IndexingJob).where(IndexingJob.id == scenario.job_id))
        await session.execute(
            delete(IndexedChunk).where(IndexedChunk.document_id == scenario.document_id)
        )
        await session.execute(
            delete(IndexedDocument).where(IndexedDocument.id == scenario.document_id)
        )
        await session.execute(
            delete(StorageObject).where(StorageObject.id == scenario.storage_object_id)
        )
        await session.execute(
            delete(StorageConnection).where(StorageConnection.id == scenario.connection_id)
        )
        await session.execute(
            delete(KnowledgeBase).where(KnowledgeBase.id == scenario.knowledge_base_id)
        )
        await session.execute(delete(Workspace).where(Workspace.id == scenario.workspace_id))
        await session.commit()


def _mock_worker_inputs(monkeypatch: pytest.MonkeyPatch) -> None:
    async def resolve_credential(
        session: AsyncSession, workspace_id: UUID, credential_id: UUID | None
    ) -> dict[str, object]:
        return {}

    def resolve_storage_credentials(**kwargs: object) -> StorageSettings:
        return StorageSettings(
            provider="aws_s3",
            endpoint=None,
            region="us-east-1",
            bucket="phase12-recovery",
            access_key_id="synthetic",
            secret_access_key="synthetic",
        )

    async def read_storage_object(
        settings: StorageSettings, key: str, max_bytes: int
    ) -> tuple[bytes, str, str | None]:
        return _CONTENT, "synthetic-etag", None

    def extract_text(content: bytes, content_type: str) -> str:
        return _TEXT

    async def embed_with_quota(
        session: AsyncSession,
        knowledge_base: KnowledgeBase,
        texts: list[str],
        *,
        job_id: UUID | None = None,
    ) -> list[list[float]]:
        return [[0.1, 0.2, 0.3] for _ in texts]

    monkeypatch.setattr(vector_indexing, "resolve_credential", resolve_credential)
    monkeypatch.setattr(vector_indexing, "resolve_storage_credentials", resolve_storage_credentials)
    monkeypatch.setattr(vector_indexing, "read_storage_object", read_storage_object)
    monkeypatch.setattr(vector_indexing, "extract_text", extract_text)
    monkeypatch.setattr(vector_indexing, "embed_with_quota", embed_with_quota)


async def _assert_empty_new_version(scenario: _Scenario, version: int) -> None:
    async with SessionFactory() as session:
        job = await session.get(IndexingJob, scenario.job_id)
        document = await session.get(IndexedDocument, scenario.document_id)
        chunks = list(
            (
                await session.scalars(
                    select(IndexedChunk).where(
                        IndexedChunk.document_id == scenario.document_id,
                        IndexedChunk.version == version,
                    )
                )
            ).all()
        )
    assert job is not None
    assert document is not None
    assert job.status == "failed"
    assert document.status == "failed"
    assert chunks == []
    assert (
        await QdrantIndex().count_document(scenario.collection, scenario.document_id, version) == 0
    )


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL and Qdrant.",
)
async def test_partial_qdrant_batch_failure_is_cleaned_and_retry_completes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_engine():
        scenario = await _create_scenario()
        _mock_worker_inputs(monkeypatch)
        index = QdrantIndex()
        collection_created = False
        original_ensure = QdrantIndex.ensure_collection
        original_upsert = QdrantIndex.upsert
        first_write = True

        async def track_collection(self: QdrantIndex, name: str, dimension: int) -> None:
            nonlocal collection_created
            await original_ensure(self, name, dimension)
            collection_created = True

        async def fail_after_first_write(
            self: QdrantIndex, name: str, points: list[dict[str, object]]
        ) -> None:
            nonlocal first_write
            await original_upsert(self, name, points)
            if first_write:
                first_write = False
                raise VectorOperationError("synthetic_qdrant_interruption")

        monkeypatch.setattr(QdrantIndex, "ensure_collection", track_collection)
        monkeypatch.setattr(QdrantIndex, "upsert", fail_after_first_write)
        try:
            await vector_indexing.run_indexing_job(scenario.job_id)
            await _assert_empty_new_version(scenario, 1)

            monkeypatch.setattr(QdrantIndex, "upsert", original_upsert)
            await vector_indexing.run_indexing_job(scenario.job_id)

            async with SessionFactory() as session:
                job = await session.get(IndexingJob, scenario.job_id)
                document = await session.get(IndexedDocument, scenario.document_id)
                chunks = list(
                    (
                        await session.scalars(
                            select(IndexedChunk).where(
                                IndexedChunk.document_id == scenario.document_id,
                                IndexedChunk.version == 1,
                            )
                        )
                    ).all()
                )
            assert job is not None
            assert document is not None
            assert job.status == "completed"
            assert job.processed_chunks == job.total_chunks
            assert document.status == "completed"
            assert document.version == 1
            assert len(chunks) == job.total_chunks
            assert (
                await index.count_document(scenario.collection, scenario.document_id, 1)
                == job.total_chunks
            )
        finally:
            try:
                if collection_created:
                    await index.delete_collection(scenario.collection)
            finally:
                await _remove_scenario(scenario)


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL and Qdrant.",
)
async def test_cancellation_during_reindex_preserves_previous_version(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_engine():
        scenario = await _create_scenario(with_previous_version=True)
        _mock_worker_inputs(monkeypatch)
        index = QdrantIndex()
        collection_created = False
        original_ensure = QdrantIndex.ensure_collection
        original_upsert = QdrantIndex.upsert
        cancellation_requested = False

        async def track_collection(self: QdrantIndex, name: str, dimension: int) -> None:
            nonlocal collection_created
            await original_ensure(self, name, dimension)
            collection_created = True

        async def cancel_after_first_batch(
            self: QdrantIndex, name: str, points: list[dict[str, object]]
        ) -> None:
            nonlocal cancellation_requested
            await original_upsert(self, name, points)
            if cancellation_requested:
                return
            cancellation_requested = True
            async with SessionFactory() as session:
                job = await session.get(IndexingJob, scenario.job_id)
                assert job is not None
                job.status = "cancelled"
                await session.commit()

        monkeypatch.setattr(QdrantIndex, "ensure_collection", track_collection)
        try:
            await index.ensure_collection(scenario.collection, 3)
            collection_created = True
            await index.upsert(
                scenario.collection,
                [
                    {
                        "id": str(point_id(scenario.document_id, 1, 0)),
                        "vector": [0.1, 0.2, 0.3],
                        "payload": {
                            "workspace_id": str(scenario.workspace_id),
                            "knowledge_base_id": str(scenario.knowledge_base_id),
                            "document_id": str(scenario.document_id),
                            "storage_object_id": str(scenario.storage_object_id),
                            "version": 1,
                            "ordinal": 0,
                            "text": "previous committed document",
                            "owner_user_id": None,
                            "granted_user_ids": [],
                        },
                    }
                ],
            )
            monkeypatch.setattr(QdrantIndex, "upsert", cancel_after_first_batch)
            await vector_indexing.run_indexing_job(scenario.job_id)

            async with SessionFactory() as session:
                job = await session.get(IndexingJob, scenario.job_id)
                document = await session.get(IndexedDocument, scenario.document_id)
                chunks = list(
                    (
                        await session.scalars(
                            select(IndexedChunk).where(
                                IndexedChunk.document_id == scenario.document_id
                            )
                        )
                    ).all()
                )
            assert job is not None
            assert document is not None
            assert job.status == "cancelled"
            assert job.total_chunks > 32
            assert job.processed_chunks == 32
            assert document.status == "completed"
            assert document.version == 1
            assert [(chunk.version, chunk.ordinal) for chunk in chunks] == [(1, 0)]
            assert await index.count_document(scenario.collection, scenario.document_id, 1) == 1
            assert await index.count_document(scenario.collection, scenario.document_id, 2) == 0
        finally:
            try:
                if collection_created:
                    await index.delete_collection(scenario.collection)
            finally:
                await _remove_scenario(scenario)
