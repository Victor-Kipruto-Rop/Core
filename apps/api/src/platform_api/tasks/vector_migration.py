"""Rebuild vector models in a shadow collection before an atomic cutover."""

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.engine import SessionFactory, dispose_engine
from ..models.storage import StorageObject
from ..models.vector import (
    IndexedChunk,
    IndexedDocument,
    IndexedDocumentGrant,
    IndexingJob,
    KnowledgeBase,
    VectorModelMigration,
)
from ..vector.engine import QdrantIndex, VectorOperationError
from ..vector.usage import EmbeddingConfiguration, embed_with_quota
from .celery_app import celery_app

_ACTIVE_INDEXING_STATUSES = (
    "pending",
    "extracting",
    "chunking",
    "embedding",
    "indexing",
    "verifying",
)
_MIGRATION_BATCH_SIZE = 32
_MIGRATION_STALE_AFTER = timedelta(minutes=10)
_PENDING_RETRY_AFTER = timedelta(minutes=5)
_OLD_COLLECTION_GRACE_PERIOD = timedelta(minutes=15)


@dataclass(frozen=True)
class _ChunkRecord:
    chunk_id: UUID
    document_id: UUID
    storage_object_id: UUID
    version: int
    ordinal: int
    text: str
    external_embedding_allowed: bool


async def _current_chunk_count(session: AsyncSession, knowledge_base_id: UUID) -> int:
    count = await session.scalar(
        select(func.count(IndexedChunk.id))
        .join(IndexedDocument, IndexedDocument.id == IndexedChunk.document_id)
        .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
        .where(
            IndexedDocument.knowledge_base_id == knowledge_base_id,
            IndexedDocument.status == "completed",
            IndexedChunk.version == IndexedDocument.version,
            StorageObject.deleted_at.is_(None),
        )
    )
    return int(count or 0)


async def _lock_current_source_objects(session: AsyncSession, knowledge_base_id: UUID) -> None:
    result = await session.execute(
        select(StorageObject.id)
        .join(IndexedDocument, IndexedDocument.storage_object_id == StorageObject.id)
        .join(IndexedChunk, IndexedChunk.document_id == IndexedDocument.id)
        .where(
            IndexedDocument.knowledge_base_id == knowledge_base_id,
            IndexedDocument.status == "completed",
            IndexedChunk.version == IndexedDocument.version,
            StorageObject.deleted_at.is_(None),
        )
        .with_for_update(of=StorageObject)
    )
    _ = result.all()


async def _load_chunk_batch(
    session: AsyncSession,
    knowledge_base_id: UUID,
    after_chunk_id: UUID | None,
) -> list[_ChunkRecord]:
    statement = (
        select(
            IndexedChunk.id,
            IndexedChunk.document_id,
            IndexedDocument.storage_object_id,
            IndexedChunk.version,
            IndexedChunk.ordinal,
            IndexedChunk.text,
            StorageObject.metadata_,
        )
        .join(IndexedDocument, IndexedDocument.id == IndexedChunk.document_id)
        .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
        .where(
            IndexedDocument.knowledge_base_id == knowledge_base_id,
            IndexedDocument.status == "completed",
            IndexedChunk.version == IndexedDocument.version,
            StorageObject.deleted_at.is_(None),
        )
        .order_by(IndexedChunk.id)
        .limit(_MIGRATION_BATCH_SIZE)
    )
    if after_chunk_id is not None:
        statement = statement.where(IndexedChunk.id > after_chunk_id)
    rows = (await session.execute(statement)).all()
    records: list[_ChunkRecord] = []
    for chunk_id, document_id, storage_id, version, ordinal, text, metadata in rows:
        metadata_value = cast(dict[str, object], metadata) if isinstance(metadata, dict) else {}
        records.append(
            _ChunkRecord(
                chunk_id=chunk_id,
                document_id=document_id,
                storage_object_id=storage_id,
                version=version,
                ordinal=ordinal,
                text=text,
                external_embedding_allowed=(
                    metadata_value.get("external_embedding_allowed") is True
                ),
            )
        )
    return records


async def _write_batch(
    session: AsyncSession,
    index: QdrantIndex,
    migration: VectorModelMigration,
    target: EmbeddingConfiguration,
    records: list[_ChunkRecord],
) -> int:
    if target.provider == "openai" and any(
        not record.external_embedding_allowed for record in records
    ):
        raise VectorOperationError("external_embedding_not_authorized")
    vectors = await embed_with_quota(session, target, [record.text for record in records])
    document_ids = {record.document_id for record in records}
    documents = list(
        (
            await session.scalars(
                select(IndexedDocument)
                .where(
                    IndexedDocument.id.in_(document_ids),
                    IndexedDocument.knowledge_base_id == migration.knowledge_base_id,
                    IndexedDocument.status == "completed",
                )
                .with_for_update()
            )
        ).all()
    )
    current_documents = {document.id: document for document in documents}
    grants: dict[UUID, list[UUID]] = {document_id: [] for document_id in document_ids}
    grant_rows = (
        await session.execute(
            select(IndexedDocumentGrant.document_id, IndexedDocumentGrant.user_id).where(
                IndexedDocumentGrant.document_id.in_(document_ids)
            )
        )
    ).all()
    for document_id, user_id in grant_rows:
        grants.setdefault(document_id, []).append(user_id)

    points: list[dict[str, object]] = []
    for record, vector in zip(records, vectors, strict=True):
        document = current_documents.get(record.document_id)
        if document is None or document.version != record.version:
            continue
        points.append(
            {
                "id": str(record.chunk_id),
                "vector": vector,
                "payload": {
                    "workspace_id": str(migration.workspace_id),
                    "knowledge_base_id": str(migration.knowledge_base_id),
                    "document_id": str(record.document_id),
                    "storage_object_id": str(record.storage_object_id),
                    "version": record.version,
                    "ordinal": record.ordinal,
                    "text": record.text,
                    "owner_user_id": (
                        str(document.owner_user_id) if document.owner_user_id else None
                    ),
                    "granted_user_ids": [
                        str(user_id) for user_id in grants.get(record.document_id, [])
                    ],
                },
            }
        )
    if points:
        await index.upsert(migration.target_collection, points)
    return len(points)


async def _clean_collection(index: QdrantIndex, collection: str) -> None:
    try:
        await index.delete_collection(collection)
    except VectorOperationError as exc:
        if str(exc) != "vector_collection_not_found":
            raise


async def _record_pre_switch_failure(
    migration_id: UUID,
    target_collection: str,
    error_type: str,
) -> None:
    async with SessionFactory() as session:
        migration = await session.get(VectorModelMigration, migration_id)
        if migration is None or migration.status != "building":
            return
        migration.status = "failed"
        migration.error_type = error_type[:100]
        migration.completed_at = datetime.now(UTC)
        try:
            await _clean_collection(QdrantIndex(), target_collection)
        except VectorOperationError:
            migration.cleanup_status = "failed"
        else:
            migration.cleanup_status = "succeeded"
        await session.commit()


async def run_vector_model_migration(migration_id: UUID) -> None:
    async with SessionFactory() as session:
        migration = await session.scalar(
            select(VectorModelMigration)
            .where(VectorModelMigration.id == migration_id)
            .with_for_update()
        )
        if migration is None or migration.status != "pending":
            return
        knowledge_base = await session.scalar(
            select(KnowledgeBase)
            .where(
                KnowledgeBase.id == migration.knowledge_base_id,
                KnowledgeBase.workspace_id == migration.workspace_id,
                KnowledgeBase.deleted_at.is_(None),
            )
            .with_for_update()
        )
        if knowledge_base is None or knowledge_base.collection != migration.source_collection:
            migration.status = "failed"
            migration.error_type = "source_collection_changed"
            migration.cleanup_status = "failed"
            migration.completed_at = datetime.now(UTC)
            await session.commit()
            return
        migration.status = "building"
        migration.started_at = datetime.now(UTC)
        migration.total_points = await _current_chunk_count(session, knowledge_base.id)
        migration.processed_points = 0
        migration.error_type = None
        await session.commit()

    index = QdrantIndex()
    try:
        await index.ensure_collection(migration.target_collection, migration.target_dimension)
        target = EmbeddingConfiguration(
            id=migration.knowledge_base_id,
            workspace_id=migration.workspace_id,
            provider=migration.target_provider,
            model=migration.target_model,
            dimension=migration.target_dimension,
            external_embedding_authorized=migration.target_external_embedding_authorized,
            cost_per_million_tokens_micros=migration.target_cost_per_million_tokens_micros,
        )
        after_chunk_id: UUID | None = None
        while True:
            async with SessionFactory() as session:
                state = await session.get(VectorModelMigration, migration_id)
                if state is None or state.status != "building":
                    return
                records = await _load_chunk_batch(
                    session, migration.knowledge_base_id, after_chunk_id
                )
                if not records:
                    break
                after_chunk_id = records[-1].chunk_id
                processed = await _write_batch(session, index, state, target, records)
                state.processed_points += processed
                await session.commit()

        async with SessionFactory() as session:
            state = await session.get(VectorModelMigration, migration_id)
            if state is None or state.status != "building":
                return
            knowledge_base = await session.scalar(
                select(KnowledgeBase)
                .where(
                    KnowledgeBase.id == state.knowledge_base_id,
                    KnowledgeBase.workspace_id == state.workspace_id,
                    KnowledgeBase.deleted_at.is_(None),
                )
                .with_for_update()
            )
            if (
                knowledge_base is None
                or knowledge_base.collection != state.source_collection
                or await session.scalar(
                    select(IndexingJob.id)
                    .where(
                        IndexingJob.knowledge_base_id == state.knowledge_base_id,
                        IndexingJob.status.in_(_ACTIVE_INDEXING_STATUSES),
                    )
                    .limit(1)
                )
                is not None
            ):
                raise VectorOperationError("model_migration_source_changed")
            await _lock_current_source_objects(session, state.knowledge_base_id)
            expected_points = await _current_chunk_count(session, state.knowledge_base_id)
            actual_points = await index.count_points(state.target_collection)
            if actual_points != expected_points or actual_points != state.processed_points:
                raise VectorOperationError("model_migration_point_count_mismatch")
            state = await session.scalar(
                select(VectorModelMigration)
                .where(VectorModelMigration.id == migration_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if state is None or state.status != "building":
                return
            knowledge_base.provider = state.target_provider
            knowledge_base.model = state.target_model
            knowledge_base.dimension = state.target_dimension
            knowledge_base.external_embedding_authorized = (
                state.target_external_embedding_authorized
            )
            knowledge_base.cost_per_million_tokens_micros = (
                state.target_cost_per_million_tokens_micros
            )
            knowledge_base.collection = state.target_collection
            state.status = "completed"
            state.cleanup_status = "pending"
            state.completed_at = datetime.now(UTC)
            await session.commit()

    except Exception as exc:
        error_type = str(exc) if isinstance(exc, VectorOperationError) else type(exc).__name__
        await _record_pre_switch_failure(
            migration_id,
            migration.target_collection,
            error_type,
        )


async def run_vector_model_migration_reconciliation() -> None:
    now = datetime.now(UTC)
    async with SessionFactory() as session:
        migrations = list(
            (
                await session.scalars(
                    select(VectorModelMigration).where(
                        VectorModelMigration.status.in_(
                            ("pending", "building", "completed", "failed")
                        )
                    )
                )
            ).all()
        )
    index = QdrantIndex()
    for migration in migrations:
        async with SessionFactory() as session:
            state = await session.get(VectorModelMigration, migration.id)
            if state is None:
                continue
            if state.status == "pending" and now - state.updated_at > _PENDING_RETRY_AFTER:
                state.updated_at = now
                await session.commit()
                celery_app.send_task(  # pyright: ignore[reportUnknownMemberType]
                    "platform_api.tasks.vector_migration.migrate_vector_model",
                    args=[str(state.id)],
                )
            elif (
                state.status == "building"
                and state.started_at is not None
                and now - state.started_at > _MIGRATION_STALE_AFTER
            ):
                state.status = "failed"
                state.error_type = "worker_interrupted"
                state.completed_at = now
                try:
                    await _clean_collection(index, state.target_collection)
                except VectorOperationError:
                    state.cleanup_status = "failed"
                else:
                    state.cleanup_status = "succeeded"
                await session.commit()
            elif (
                state.status == "completed"
                and state.cleanup_status in ("pending", "failed")
                and state.completed_at is not None
                and now - state.completed_at > _OLD_COLLECTION_GRACE_PERIOD
            ):
                try:
                    await _clean_collection(index, state.source_collection)
                except VectorOperationError:
                    state.cleanup_status = "failed"
                    state.error_type = "old_collection_cleanup_failed"
                else:
                    state.cleanup_status = "succeeded"
                    state.error_type = None
                await session.commit()
            elif state.status == "failed" and state.cleanup_status == "failed":
                try:
                    await _clean_collection(index, state.target_collection)
                except VectorOperationError:
                    continue
                state.cleanup_status = "succeeded"
                await session.commit()


def migrate_vector_model(migration_id: str) -> None:
    async def run() -> None:
        try:
            await run_vector_model_migration(UUID(migration_id))
        finally:
            await dispose_engine()

    asyncio.run(run())


def reconcile_vector_model_migrations() -> None:
    async def run() -> None:
        try:
            await run_vector_model_migration_reconciliation()
        finally:
            await dispose_engine()

    asyncio.run(run())


celery_app.task(  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
    name="platform_api.tasks.vector_migration.migrate_vector_model"
)(migrate_vector_model)
celery_app.task(  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
    name="platform_api.tasks.vector_migration.reconcile_vector_model_migrations"
)(reconcile_vector_model_migrations)  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
