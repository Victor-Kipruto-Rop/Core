"""Live shadow-collection migration acceptance with a deterministic embedder."""

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import uuid4

import pytest
from platform_api.database.engine import SessionFactory, engine
from platform_api.models.core import User, Workspace
from platform_api.models.storage import StorageConnection, StorageObject
from platform_api.models.vector import (
    IndexedChunk,
    IndexedDocument,
    IndexedDocumentGrant,
    KnowledgeBase,
    VectorModelMigration,
)
from platform_api.tasks import vector_migration
from platform_api.vector.engine import QdrantIndex, VectorOperationError
from sqlalchemy.ext.asyncio import AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1"
_TEXT = "preserve this source chunk"


@asynccontextmanager
async def _isolated_engine() -> AsyncIterator[None]:
    await engine.dispose()
    try:
        yield
    finally:
        await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL and Qdrant.",
)
async def test_shadow_migration_cutover_acl_failure_and_deferred_cleanup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_engine():
        workspace_id = uuid4()
        connection_id = uuid4()
        owner_id = uuid4()
        granted_user_id = uuid4()
        storage_object_id = uuid4()
        knowledge_base_id = uuid4()
        document_id = uuid4()
        chunk_id = uuid4()
        first_migration_id = uuid4()
        failed_migration_id = uuid4()
        source_collection = f"phase12-migration-source-{uuid4().hex}"
        first_target_collection = f"phase12-migration-target-{uuid4().hex}"
        failed_target_collection = f"phase12-migration-failed-{uuid4().hex}"
        index = QdrantIndex()
        created_collections: list[str] = []

        async def embed_success(
            _session: AsyncSession,
            configuration: vector_migration.EmbeddingConfiguration,
            texts: list[str],
        ) -> list[list[float]]:
            assert configuration.provider == "openai"
            assert texts == ["preserve this source chunk"]
            return [[0.1, 0.2] for _ in texts]

        monkeypatch.setattr(vector_migration, "embed_with_quota", embed_success)
        try:
            await index.ensure_collection(source_collection, 3)
            created_collections.append(source_collection)
            await index.upsert(
                source_collection,
                [
                    {
                        "id": str(chunk_id),
                        "vector": [0.1, 0.2, 0.3],
                        "payload": {
                            "workspace_id": str(workspace_id),
                            "knowledge_base_id": str(knowledge_base_id),
                            "document_id": str(document_id),
                            "storage_object_id": str(storage_object_id),
                            "version": 1,
                            "ordinal": 0,
                            "text": _TEXT,
                            "owner_user_id": str(owner_id),
                            "granted_user_ids": [str(granted_user_id)],
                        },
                    }
                ],
            )
            async with SessionFactory() as session:
                session.add(
                    Workspace(
                        id=workspace_id,
                        name="Model migration acceptance",
                        slug=f"phase12-migration-{workspace_id.hex}",
                        status="active",
                        settings={},
                    )
                )
                session.add_all(
                    [
                        User(
                            id=owner_id,
                            email=f"{owner_id.hex}@example.test",
                            display_name="Migration owner",
                        ),
                        User(
                            id=granted_user_id,
                            email=f"{granted_user_id.hex}@example.test",
                            display_name="Migration grantee",
                        ),
                    ]
                )
                await session.flush()
                session.add(
                    StorageConnection(
                        id=connection_id,
                        workspace_id=workspace_id,
                        name="Migration acceptance source",
                        provider="aws_s3",
                        region="us-east-1",
                        bucket="phase12-migration",
                        status="configured",
                        read_enabled=True,
                        write_enabled=True,
                    )
                )
                await session.flush()
                session.add(
                    StorageObject(
                        id=storage_object_id,
                        workspace_id=workspace_id,
                        connection_id=connection_id,
                        object_key=f"workspaces/{workspace_id}/source.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=len(_TEXT),
                        checksum_sha256="a" * 64,
                        status="committed",
                        metadata_={"external_embedding_allowed": True},
                    )
                )
                await session.flush()
                session.add(
                    KnowledgeBase(
                        id=knowledge_base_id,
                        workspace_id=workspace_id,
                        name="Model migration acceptance",
                        provider="openai",
                        model="source-model",
                        dimension=3,
                        external_embedding_authorized=True,
                        collection=source_collection,
                    )
                )
                await session.flush()
                session.add(
                    IndexedDocument(
                        id=document_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=knowledge_base_id,
                        storage_object_id=storage_object_id,
                        owner_user_id=owner_id,
                        version=1,
                        status="completed",
                        chunk_count=1,
                    )
                )
                await session.flush()
                session.add_all(
                    [
                        IndexedChunk(
                            id=chunk_id,
                            workspace_id=workspace_id,
                            document_id=document_id,
                            version=1,
                            ordinal=0,
                            content_hash="b" * 64,
                            text=_TEXT,
                            source_start=0,
                            source_end=len(_TEXT),
                        ),
                        IndexedDocumentGrant(
                            workspace_id=workspace_id,
                            document_id=document_id,
                            user_id=granted_user_id,
                        ),
                        VectorModelMigration(
                            id=first_migration_id,
                            workspace_id=workspace_id,
                            knowledge_base_id=knowledge_base_id,
                            source_collection=source_collection,
                            target_collection=first_target_collection,
                            target_provider="openai",
                            target_model="target-model",
                            target_dimension=2,
                            target_external_embedding_authorized=True,
                            target_cost_per_million_tokens_micros=20_000,
                            status="pending",
                            cleanup_status="not_needed",
                        ),
                    ]
                )
                await session.commit()

            created_collections.append(first_target_collection)
            await vector_migration.run_vector_model_migration(first_migration_id)

            async with SessionFactory() as session:
                knowledge_base = await session.get(KnowledgeBase, knowledge_base_id)
                migration = await session.get(VectorModelMigration, first_migration_id)
                assert knowledge_base is not None
                assert migration is not None
                assert knowledge_base.collection == first_target_collection
                assert knowledge_base.model == "target-model"
                assert knowledge_base.dimension == 2
                assert migration.status == "completed"
                assert migration.total_points == 1
                assert migration.processed_points == 1
                assert migration.cleanup_status == "pending"

            response = await index.scroll_points(first_target_collection, workspace_id, limit=10)
            result_value = response.get("result")
            assert isinstance(result_value, dict)
            result = cast(dict[str, object], result_value)
            points_value = result.get("points")
            assert isinstance(points_value, list)
            points = cast(list[object], points_value)
            assert len(points) == 1
            point_value = points[0]
            assert isinstance(point_value, dict)
            point = cast(dict[str, object], point_value)
            payload_value = point.get("payload")
            assert isinstance(payload_value, dict)
            payload = cast(dict[str, object], payload_value)
            assert payload.get("owner_user_id") == str(owner_id)
            assert payload.get("granted_user_ids") == [str(granted_user_id)]
            assert await index.count_points(source_collection) == 1

            async def fail_embedding(
                _session: AsyncSession,
                _configuration: vector_migration.EmbeddingConfiguration,
                _texts: list[str],
            ) -> list[list[float]]:
                raise VectorOperationError("synthetic_migration_provider_failure")

            monkeypatch.setattr(vector_migration, "embed_with_quota", fail_embedding)
            async with SessionFactory() as session:
                session.add(
                    VectorModelMigration(
                        id=failed_migration_id,
                        workspace_id=workspace_id,
                        knowledge_base_id=knowledge_base_id,
                        source_collection=first_target_collection,
                        target_collection=failed_target_collection,
                        target_provider="openai",
                        target_model="failed-model",
                        target_dimension=4,
                        target_external_embedding_authorized=True,
                        target_cost_per_million_tokens_micros=20_000,
                        status="pending",
                        cleanup_status="not_needed",
                    )
                )
                await session.commit()
            await vector_migration.run_vector_model_migration(failed_migration_id)
            created_collections.append(failed_target_collection)

            async with SessionFactory() as session:
                knowledge_base = await session.get(KnowledgeBase, knowledge_base_id)
                migration = await session.get(VectorModelMigration, failed_migration_id)
                assert knowledge_base is not None
                assert migration is not None
                assert knowledge_base.collection == first_target_collection
                assert migration.status == "failed"
                assert migration.error_type == "synthetic_migration_provider_failure"
                assert migration.cleanup_status == "succeeded"
            assert await index.count_points(first_target_collection) == 1

            async with SessionFactory() as session:
                migration = await session.get(VectorModelMigration, first_migration_id)
                assert migration is not None
                migration.completed_at = datetime.now(UTC) - timedelta(minutes=20)
                await session.commit()
            await vector_migration.run_vector_model_migration_reconciliation()
            async with SessionFactory() as session:
                migration = await session.get(VectorModelMigration, first_migration_id)
                assert migration is not None
                assert migration.cleanup_status == "succeeded"
            with pytest.raises(VectorOperationError, match="vector_collection_not_found"):
                await index.count_points(source_collection)
            created_collections.remove(source_collection)
        finally:
            for collection in created_collections:
                try:
                    await index.delete_collection(collection)
                except VectorOperationError:
                    pass
            async with SessionFactory() as session:
                workspace = await session.get(Workspace, workspace_id)
                if workspace is not None:
                    await session.delete(workspace)
                    await session.commit()
