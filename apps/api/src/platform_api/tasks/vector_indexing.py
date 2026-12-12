"""Celery indexing of bounded, existing workspace storage objects."""

import asyncio
import hashlib
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

from sqlalchemy import delete, select

from ..connectors.runtime import resolve_credential
from ..database.engine import SessionFactory, dispose_engine
from ..models.storage import StorageConnection, StorageObject
from ..models.vector import (
    IndexedChunk,
    IndexedDocument,
    IndexedDocumentGrant,
    IndexingJob,
    KnowledgeBase,
)
from ..storage.providers import ProviderKey, read_storage_object, resolve_storage_credentials
from ..vector.engine import (
    QdrantIndex,
    VectorOperationError,
    chunk_text,
    extract_text,
    point_id,
    semantic_chunk_text,
)
from ..vector.usage import embed_with_quota, embedding_configuration
from .celery_app import celery_app


async def _set_status(job_id: UUID, status: str, *, error_type: str | None = None) -> None:
    async with SessionFactory() as session:
        job = await session.get(IndexingJob, job_id)
        if job is None or job.status == "cancelled":
            return
        job.status = status
        job.error_type = error_type
        if status == "extracting":
            job.started_at = datetime.now(UTC)
        if status in {"completed", "failed"}:
            job.finished_at = datetime.now(UTC)
        await session.commit()


async def run_indexing_job(job_id: UUID) -> None:
    async with SessionFactory() as session:
        job = await session.scalar(
            select(IndexingJob).where(IndexingJob.id == job_id).with_for_update()
        )
        if job is None or job.status not in {"pending", "failed"}:
            return
        job.status = "extracting"
        job.started_at = datetime.now(UTC)
        job.error_type = None
        await session.commit()
        document = await session.get(IndexedDocument, job.document_id)
        kb = await session.get(KnowledgeBase, job.knowledge_base_id)
        if (
            document is None
            or kb is None
            or document.workspace_id != job.workspace_id
            or kb.workspace_id != job.workspace_id
        ):
            await _set_status(job_id, "failed", error_type="invalid_job_scope")
            return
        obj = await session.scalar(
            select(StorageObject).where(
                StorageObject.id == document.storage_object_id,
                StorageObject.workspace_id == job.workspace_id,
                StorageObject.deleted_at.is_(None),
            )
        )
        if (
            obj is None
            or obj.byte_size > 20 * 1024 * 1024
            or not obj.object_key.startswith(f"workspaces/{job.workspace_id}/")
        ):
            await _set_status(job_id, "failed", error_type="storage_object_unavailable")
            return
        if kb.provider == "openai" and (
            not kb.external_embedding_authorized
            or obj.metadata_.get("external_embedding_allowed") is not True
        ):
            await _set_status(job_id, "failed", error_type="external_embedding_not_authorized")
            return
        connection = await session.scalar(
            select(StorageConnection).where(
                StorageConnection.id == obj.connection_id,
                StorageConnection.workspace_id == job.workspace_id,
                StorageConnection.read_enabled.is_(True),
            )
        )
        if connection is None:
            await _set_status(job_id, "failed", error_type="storage_connection_unavailable")
            return
        version = document.version + 1
        index = QdrantIndex()
        collection_name = kb.collection
        document_id = document.id
        try:
            credential = await resolve_credential(
                session, job.workspace_id, connection.credential_id
            )
            settings = resolve_storage_credentials(
                provider=cast(ProviderKey, connection.provider),
                endpoint=connection.endpoint,
                region=connection.region,
                bucket=connection.bucket,
                credential=credential,
            )
            content, _, _ = await read_storage_object(settings, obj.object_key, 20 * 1024 * 1024)
            digest = hashlib.sha256(content).hexdigest()
            if digest != obj.checksum_sha256 or len(content) != obj.byte_size:
                raise VectorOperationError("storage_integrity_failed")
            if digest == document.content_hash and document.status == "completed":
                await index.ensure_collection(kb.collection, kb.dimension)
                if (
                    await index.count_document(kb.collection, document.id, document.version)
                    == document.chunk_count
                ):
                    await _set_status(job_id, "completed")
                    return
            text = extract_text(content, obj.content_type)
            await _set_status(job_id, "chunking")
            if kb.chunking_strategy == "semantic":

                async def semantic_embed(
                    texts: list[str], provider: str, model: str, dimension: int
                ) -> list[list[float]]:
                    if provider != kb.provider or model != kb.model or dimension != kb.dimension:
                        raise VectorOperationError("semantic_embedding_configuration_changed")
                    return await embed_with_quota(
                        session, embedding_configuration(kb), texts, job_id=job_id
                    )

                chunks = await semantic_chunk_text(
                    text,
                    kb.chunk_size,
                    kb.chunk_overlap,
                    kb.provider,
                    kb.model,
                    kb.dimension,
                    kb.semantic_similarity_threshold,
                    semantic_embed,
                )
            else:
                chunks = chunk_text(text, kb.chunk_size, kb.chunk_overlap, kb.chunking_strategy)
            if len(chunks) > 10000:
                raise VectorOperationError("too_many_chunks")
            granted_user_ids = list(
                (
                    await session.scalars(
                        select(IndexedDocumentGrant.user_id).where(
                            IndexedDocumentGrant.workspace_id == job.workspace_id,
                            IndexedDocumentGrant.document_id == document.id,
                        )
                    )
                ).all()
            )
            await session.execute(
                delete(IndexedChunk).where(
                    IndexedChunk.document_id == document.id, IndexedChunk.version == version
                )
            )
            job.total_chunks = len(chunks)
            document.status = "indexing"
            await session.commit()
            await index.ensure_collection(kb.collection, kb.dimension)
            await index.delete_document_version(kb.collection, document.id, version)
            await _set_status(job_id, "embedding")
            for start in range(0, len(chunks), 32):
                await session.refresh(job)
                if job.status == "cancelled":
                    await index.delete_document_version(kb.collection, document.id, version)
                    await session.execute(
                        delete(IndexedChunk).where(
                            IndexedChunk.document_id == document.id,
                            IndexedChunk.version == version,
                        )
                    )
                    document.status = "completed" if document.version else "cancelled"
                    await session.commit()
                    return
                batch = chunks[start : start + 32]
                vectors = await embed_with_quota(
                    session,
                    embedding_configuration(kb),
                    [chunk.text for chunk in batch],
                    job_id=job_id,
                )
                await _set_status(job_id, "indexing")
                points: list[dict[str, object]] = []
                for chunk, vector in zip(batch, vectors, strict=True):
                    points.append(
                        {
                            "id": str(point_id(document.id, version, chunk.ordinal)),
                            "vector": vector,
                            "payload": {
                                "workspace_id": str(job.workspace_id),
                                "knowledge_base_id": str(kb.id),
                                "document_id": str(document.id),
                                "storage_object_id": str(obj.id),
                                "version": version,
                                "ordinal": chunk.ordinal,
                                "text": chunk.text,
                                "owner_user_id": (
                                    str(document.owner_user_id) if document.owner_user_id else None
                                ),
                                "granted_user_ids": [str(user_id) for user_id in granted_user_ids],
                            },
                        }
                    )
                    session.add(
                        IndexedChunk(
                            id=point_id(document.id, version, chunk.ordinal),
                            workspace_id=job.workspace_id,
                            document_id=document.id,
                            version=version,
                            ordinal=chunk.ordinal,
                            content_hash=chunk.digest,
                            text=chunk.text,
                            source_start=chunk.start,
                            source_end=chunk.end,
                        )
                    )
                await index.upsert(kb.collection, points)
                job.processed_chunks = start + len(batch)
                await session.commit()
            await session.refresh(job)
            if job.status == "cancelled":
                await index.delete_document_version(kb.collection, document.id, version)
                await session.execute(
                    delete(IndexedChunk).where(
                        IndexedChunk.document_id == document.id,
                        IndexedChunk.version == version,
                    )
                )
                document.status = "completed" if document.version else "cancelled"
                await session.commit()
                return
            await _set_status(job_id, "verifying")
            count = await index.count_document(kb.collection, document.id, version)
            if count != len(chunks):
                raise VectorOperationError("vector_count_mismatch")
            locked_job = await session.scalar(
                select(IndexingJob)
                .where(IndexingJob.id == job.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if locked_job is None or locked_job.status == "cancelled":
                await index.delete_document_version(kb.collection, document.id, version)
                await session.execute(
                    delete(IndexedChunk).where(
                        IndexedChunk.document_id == document.id,
                        IndexedChunk.version == version,
                    )
                )
                document.status = "completed" if document.version else "cancelled"
                await session.commit()
                return
            document.content_hash = digest
            document.version = version
            document.chunk_count = len(chunks)
            document.byte_size = len(content)
            document.status = "completed"
            locked_job.status = "completed"
            locked_job.finished_at = datetime.now(UTC)
            await session.commit()
            try:
                await index.delete_document_version(
                    kb.collection, document.id, version, exclude=True
                )
                await session.execute(
                    delete(IndexedChunk).where(
                        IndexedChunk.document_id == document.id,
                        IndexedChunk.version != version,
                    )
                )
                await session.commit()
            except Exception:
                await session.rollback()
                try:
                    await session.refresh(job)
                    job.status = "partially_completed"
                    job.error_type = "stale_index_cleanup_failed"
                    await session.commit()
                except Exception:
                    # The new version is already committed; never delete its vectors.
                    await session.rollback()
        except Exception as exc:
            await session.rollback()
            try:
                await index.delete_document_version(collection_name, document_id, version)
            except VectorOperationError:
                pass  # The completed-version gate keeps unverified vectors out of search.
            await session.execute(
                delete(IndexedChunk).where(
                    IndexedChunk.document_id == document_id,
                    IndexedChunk.version == version,
                )
            )
            await session.refresh(job)
            await session.refresh(document)
            document.status = "completed" if document.version else "failed"
            error_type = str(exc) if isinstance(exc, VectorOperationError) else type(exc).__name__
            document.error_type = error_type[:100]
            if job.status != "cancelled":
                job.status = "failed"
                job.error_type = error_type[:100]
            job.finished_at = datetime.now(UTC)
            await session.commit()


def index_document(job_id: str) -> None:
    async def run() -> None:
        try:
            await run_indexing_job(UUID(job_id))
        finally:
            await dispose_engine()

    asyncio.run(run())


async def run_vector_reconciliation(knowledge_base_id: UUID | None = None) -> None:
    now = datetime.now(UTC)
    active_statuses = {"pending", "extracting", "chunking", "embedding", "indexing", "verifying"}
    knowledge_base_query = select(KnowledgeBase.id).where(KnowledgeBase.deleted_at.is_(None))
    if knowledge_base_id is not None:
        knowledge_base_query = knowledge_base_query.where(KnowledgeBase.id == knowledge_base_id)
    async with SessionFactory() as session:
        knowledge_base_ids = list((await session.scalars(knowledge_base_query)).all())

    for knowledge_base_id in knowledge_base_ids:
        async with SessionFactory() as session:
            kb = await session.get(KnowledgeBase, knowledge_base_id)
            if kb is None:
                continue
            index = QdrantIndex()
            documents = list(
                (
                    await session.execute(
                        select(IndexedDocument, StorageObject)
                        .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
                        .where(IndexedDocument.knowledge_base_id == kb.id)
                    )
                ).all()
            )
            for document, source in documents:
                if source.deleted_at is not None:
                    if document.status != "source_deleted":
                        await index.delete_document(kb.collection, document.id)
                        await session.execute(
                            delete(IndexedChunk).where(IndexedChunk.document_id == document.id)
                        )
                        document.status = "source_deleted"
                        document.chunk_count = 0
                        await session.commit()
                    continue
                if (
                    document.status == "completed"
                    and source.checksum_sha256 == document.content_hash
                    and await index.count_document(kb.collection, document.id, document.version)
                    == document.chunk_count
                ):
                    active_job = await session.scalar(
                        select(IndexingJob.id).where(
                            IndexingJob.document_id == document.id,
                            IndexingJob.status.in_(active_statuses),
                        )
                    )
                    if active_job is None:
                        await session.execute(
                            delete(IndexedChunk).where(
                                IndexedChunk.document_id == document.id,
                                IndexedChunk.version != document.version,
                            )
                        )
                        await session.commit()
                    continue
                active = await session.scalar(
                    select(IndexingJob)
                    .where(
                        IndexingJob.document_id == document.id,
                        IndexingJob.status.in_(active_statuses),
                    )
                    .order_by(IndexingJob.created_at.desc())
                )
                if active is not None:
                    age = now - active.updated_at
                    if active.status == "pending" and age > timedelta(minutes=5):
                        active.updated_at = now
                        await session.commit()
                        celery_app.send_task(  # pyright: ignore[reportUnknownMemberType]
                            "platform_api.tasks.vector_indexing.index_document",
                            args=[str(active.id)],
                        )
                    elif active.status != "pending" and age > timedelta(minutes=10):
                        active.status = "failed"
                        active.error_type = "worker_interrupted"
                        active.finished_at = now
                        document.status = "completed" if document.version else "failed"
                        await session.commit()
                        active = None
                    else:
                        continue
                if active is None:
                    job = IndexingJob(
                        workspace_id=kb.workspace_id,
                        knowledge_base_id=kb.id,
                        document_id=document.id,
                        status="pending",
                    )
                    session.add(job)
                    await session.commit()
                    celery_app.send_task(  # pyright: ignore[reportUnknownMemberType]
                        "platform_api.tasks.vector_indexing.index_document",
                        args=[str(job.id)],
                    )

            offset: object | None = None
            while True:
                result = await index.scroll_points(kb.collection, None, offset, limit=256)
                result_obj = result.get("result")
                if not isinstance(result_obj, dict):
                    raise VectorOperationError("vector_scroll_unavailable")
                page = cast(dict[str, object], result_obj)
                points_obj = page.get("points")
                points = (
                    cast(list[dict[str, object]], points_obj)
                    if isinstance(points_obj, list)
                    else []
                )
                if not points:
                    break
                point_document_ids: set[UUID] = set()
                for point in points:
                    payload = point.get("payload")
                    if not isinstance(payload, dict):
                        continue
                    document_value = cast(dict[str, object], payload).get("document_id")
                    if isinstance(document_value, str):
                        try:
                            point_document_ids.add(UUID(document_value))
                        except ValueError:
                            continue
                current: dict[UUID, tuple[int, str, datetime | None]] = {}
                active_document_ids: set[UUID] = set()
                if point_document_ids:
                    current_result = await session.execute(
                        select(
                            IndexedDocument.id,
                            IndexedDocument.version,
                            IndexedDocument.status,
                            StorageObject.deleted_at,
                        )
                        .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
                        .where(
                            IndexedDocument.knowledge_base_id == kb.id,
                            IndexedDocument.id.in_(point_document_ids),
                        )
                    )
                    for document_id, version, status, deleted_at in current_result:
                        current[document_id] = (version, status, deleted_at)
                    active_result = await session.scalars(
                        select(IndexingJob.document_id).where(
                            IndexingJob.knowledge_base_id == kb.id,
                            IndexingJob.document_id.in_(point_document_ids),
                            IndexingJob.status.in_(active_statuses),
                        )
                    )
                    active_document_ids.update(active_result.all())
                orphan_point_ids: list[str] = []
                for point in points:
                    payload = point.get("payload")
                    payload_data = (
                        cast(dict[str, object], payload) if isinstance(payload, dict) else {}
                    )
                    document_value = payload_data.get("document_id")
                    version_value = payload_data.get("version")
                    point_id_value = point.get("id")
                    try:
                        document_id = (
                            UUID(document_value) if isinstance(document_value, str) else None
                        )
                    except ValueError:
                        document_id = None
                    current_document = current.get(document_id) if document_id else None
                    if (
                        current_document is None
                        or current_document[2] is not None
                        or (
                            version_value != current_document[0]
                            and not (
                                document_id in active_document_ids
                                and version_value == current_document[0] + 1
                            )
                        )
                        or payload_data.get("workspace_id") != str(kb.workspace_id)
                    ):
                        if isinstance(point_id_value, (str, int)):
                            orphan_point_ids.append(str(point_id_value))
                await index.delete_point_ids(kb.collection, orphan_point_ids)
                offset = page.get("next_page_offset")
                if offset is None:
                    break


def reconcile_vector_indexes() -> None:
    async def run() -> None:
        try:
            await run_vector_reconciliation()
        finally:
            await dispose_engine()

    asyncio.run(run())


celery_app.task(name="platform_api.tasks.vector_indexing.index_document")(index_document)  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
celery_app.task(  # pyright: ignore[reportUnknownMemberType]
    name="platform_api.tasks.vector_indexing.reconcile_vector_indexes"
)(reconcile_vector_indexes)
