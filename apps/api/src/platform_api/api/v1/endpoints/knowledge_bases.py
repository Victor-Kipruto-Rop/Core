"""Workspace-authorized knowledge base metadata and retrieval."""

from datetime import UTC, datetime
from typing import Literal, cast
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from platform_shared import get_settings
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.core import Workspace, WorkspaceMembership
from ....models.storage import StorageObject
from ....models.vector import (
    EmbeddingUsage,
    IndexedChunk,
    IndexedDocument,
    IndexedDocumentGrant,
    IndexingJob,
    IndexSnapshot,
    KnowledgeBase,
    VectorModelMigration,
)
from ....tasks.celery_app import celery_app
from ....vector.access import document_access_filter
from ....vector.engine import QdrantIndex, VectorOperationError
from ....vector.usage import (
    embed_with_quota,
    embedding_configuration,
    embedding_provider_is_authorized,
    workspace_embedding_quota,
)

router = APIRouter(prefix="/workspaces/{workspace_id}/knowledge-bases", tags=["knowledge-bases"])


class KnowledgeBaseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=2000)
    provider: str = Field(pattern="^(openai|ollama)$")
    model: str = Field(min_length=1, max_length=255)
    dimension: int = Field(ge=1, le=8192)
    cost_per_million_tokens_micros: int | None = Field(default=None, ge=0, le=1_000_000_000)
    external_embedding_authorized: bool = False
    chunk_size: int = Field(default=800, ge=32, le=8000)
    chunk_overlap: int = Field(default=100, ge=0, le=7999)
    chunking_strategy: str = Field(
        default="fixed", pattern="^(fixed|recursive|token|heading|semantic)$"
    )
    semantic_similarity_threshold: float = Field(default=0.72, ge=0, le=1)

    @model_validator(mode="after")
    def valid_overlap(self) -> "KnowledgeBaseCreate":
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be smaller than chunk_size")
        if self.provider == "openai" and not self.external_embedding_authorized:
            raise ValueError("OpenAI embedding requires explicit external-data authorization")
        return self


class KnowledgeBaseUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, pattern="^(active|archived)$")


class SearchQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1, max_length=4000)
    top_k: int = Field(default=10, ge=1, le=50)
    document_id: UUID | None = None
    score_threshold: float = Field(default=0, ge=0, le=1)


class DocumentGrantUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_ids: list[UUID] = Field(max_length=1000)


class EmbeddingQuotaUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    monthly_token_limit: int = Field(ge=1, le=1_000_000_000_000)
    monthly_budget_micros: int = Field(ge=0, le=1_000_000_000_000)


class VectorModelMigrationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Literal["openai", "ollama"]
    model: str = Field(min_length=1, max_length=255)
    dimension: int = Field(ge=1, le=8192)
    external_embedding_authorized: bool = False
    cost_per_million_tokens_micros: int | None = Field(default=None, ge=0, le=1_000_000_000)

    @model_validator(mode="after")
    def require_external_authorization(self) -> "VectorModelMigrationCreate":
        if self.provider == "openai" and not self.external_embedding_authorized:
            raise ValueError("OpenAI embedding requires explicit external-data authorization")
        return self


async def _kb(
    session: AsyncSession,
    workspace_id: UUID,
    kb_id: UUID,
    *,
    for_update: bool = False,
) -> KnowledgeBase:
    statement = select(KnowledgeBase).where(
        KnowledgeBase.workspace_id == workspace_id,
        KnowledgeBase.id == kb_id,
        KnowledgeBase.deleted_at.is_(None),
    )
    if for_update:
        statement = statement.with_for_update()
    kb = await session.scalar(statement)
    if kb is None:
        raise HTTPException(404, "Knowledge base not found")
    return kb


async def _active_model_migration(
    session: AsyncSession,
    knowledge_base_id: UUID,
) -> VectorModelMigration | None:
    return await session.scalar(
        select(VectorModelMigration)
        .where(
            VectorModelMigration.knowledge_base_id == knowledge_base_id,
            VectorModelMigration.status.in_(("pending", "building")),
        )
        .limit(1)
    )


def _view(kb: KnowledgeBase) -> dict[str, object]:
    return {
        "id": kb.id,
        "workspace_id": kb.workspace_id,
        "name": kb.name,
        "description": kb.description,
        "status": kb.status,
        "provider": kb.provider,
        "model": kb.model,
        "dimension": kb.dimension,
        "cost_per_million_tokens_micros": kb.cost_per_million_tokens_micros,
        "external_embedding_authorized": kb.external_embedding_authorized,
        "chunk_size": kb.chunk_size,
        "chunk_overlap": kb.chunk_overlap,
        "chunking_strategy": kb.chunking_strategy,
        "semantic_similarity_threshold": kb.semantic_similarity_threshold,
        "created_at": kb.created_at,
    }


def _snapshot_view(snapshot: IndexSnapshot) -> dict[str, object]:
    return {
        "id": snapshot.id,
        "knowledge_base_id": snapshot.knowledge_base_id,
        "snapshot_name": snapshot.snapshot_name,
        "point_count": snapshot.point_count,
        "size_bytes": snapshot.size_bytes,
        "checksum": snapshot.checksum,
        "created_at": snapshot.created_at,
    }


def _model_migration_view(migration: VectorModelMigration) -> dict[str, object]:
    return {
        "id": migration.id,
        "knowledge_base_id": migration.knowledge_base_id,
        "source_collection": migration.source_collection,
        "target_provider": migration.target_provider,
        "target_model": migration.target_model,
        "target_dimension": migration.target_dimension,
        "status": migration.status,
        "total_points": migration.total_points,
        "processed_points": migration.processed_points,
        "error_type": migration.error_type,
        "cleanup_status": migration.cleanup_status,
        "created_at": migration.created_at,
        "started_at": migration.started_at,
        "completed_at": migration.completed_at,
    }


def _can_manage_document(document: IndexedDocument, context: WorkspaceContext) -> bool:
    return "members.update" in context.permissions or (
        context.membership is not None and document.owner_user_id == context.membership.user_id
    )


async def _document(
    session: AsyncSession,
    workspace_id: UUID,
    kb_id: UUID,
    document_id: UUID,
    context: WorkspaceContext,
) -> IndexedDocument:
    document = await session.scalar(
        select(IndexedDocument).where(
            IndexedDocument.workspace_id == workspace_id,
            IndexedDocument.knowledge_base_id == kb_id,
            IndexedDocument.id == document_id,
            document_access_filter(workspace_id, context),
        )
    )
    if document is None:
        raise HTTPException(404, "Document not found")
    return document


def _audit(
    workspace_id: UUID,
    context: WorkspaceContext,
    request: Request,
    action: str,
    resource_id: UUID,
    resource_type: str = "knowledge_base",
) -> AuditLog:
    return AuditLog(
        workspace_id=workspace_id,
        actor_id=context.membership.user_id if context.membership else None,
        actor_type=context.principal.principal_type,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome="success",
        request_id=context.correlation_id,
        created_at=datetime.now(UTC),
    )


@router.post("", status_code=201)
async def create_knowledge_base(
    workspace_id: UUID,
    body: KnowledgeBaseCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = KnowledgeBase(
        id=uuid4(),
        workspace_id=workspace_id,
        name=body.name.strip(),
        description=body.description,
        provider=body.provider,
        model=body.model,
        dimension=body.dimension,
        cost_per_million_tokens_micros=(
            body.cost_per_million_tokens_micros
            if body.cost_per_million_tokens_micros is not None
            else 20_000
            if body.provider == "openai"
            else 0
        ),
        external_embedding_authorized=body.external_embedding_authorized,
        chunk_size=body.chunk_size,
        chunk_overlap=body.chunk_overlap,
        chunking_strategy=body.chunking_strategy,
        semantic_similarity_threshold=body.semantic_similarity_threshold,
        collection=f"core_kb_{uuid4().hex}",
    )
    session.add(kb)
    try:
        await QdrantIndex().ensure_collection(kb.collection, kb.dimension)
        session.add(_audit(workspace_id, context, request, "knowledge_base.created", kb.id))
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        try:
            await QdrantIndex().delete_collection(kb.collection)
        except VectorOperationError:
            pass
        raise HTTPException(409, "Knowledge base name already exists") from exc
    except VectorOperationError as exc:
        await session.rollback()
        raise HTTPException(503, str(exc)) from exc
    return _view(kb)


@router.get("")
async def list_knowledge_bases(
    workspace_id: UUID,
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    predicate = (KnowledgeBase.workspace_id == workspace_id, KnowledgeBase.deleted_at.is_(None))
    total = await session.scalar(select(func.count()).select_from(KnowledgeBase).where(*predicate))
    rows = (
        (
            await session.execute(
                select(KnowledgeBase)
                .where(*predicate)
                .order_by(KnowledgeBase.created_at.desc())
                .limit(limit)
                .offset(offset)
            )
        )
        .scalars()
        .all()
    )
    return {
        "items": [_view(row) for row in rows],
        "total": total or 0,
        "limit": limit,
        "offset": offset,
    }


@router.get("/{kb_id}")
async def get_knowledge_base(
    workspace_id: UUID,
    kb_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    return _view(await _kb(session, workspace_id, kb_id))


@router.patch("/{kb_id}")
async def update_knowledge_base(
    workspace_id: UUID,
    kb_id: UUID,
    body: KnowledgeBaseUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    if await _active_model_migration(session, kb.id) is not None:
        raise HTTPException(409, "Wait for the active model migration before updating")
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(kb, key, value)
    session.add(_audit(workspace_id, context, request, "knowledge_base.updated", kb.id))
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(409, "Knowledge base name already exists") from exc
    return _view(kb)


@router.post("/{kb_id}/model-migrations", status_code=202)
async def start_vector_model_migration(
    workspace_id: UUID,
    kb_id: UUID,
    body: VectorModelMigrationCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await session.scalar(
        select(KnowledgeBase)
        .where(
            KnowledgeBase.workspace_id == workspace_id,
            KnowledgeBase.id == kb_id,
            KnowledgeBase.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if kb is None:
        raise HTTPException(404, "Knowledge base not found")
    if kb.status != "active":
        raise HTTPException(409, "Archive state prevents model migration")
    active_jobs = await session.scalar(
        select(IndexingJob.id)
        .where(
            IndexingJob.knowledge_base_id == kb.id,
            IndexingJob.status.in_(
                ["pending", "extracting", "chunking", "embedding", "indexing", "verifying"]
            ),
        )
        .limit(1)
    )
    if active_jobs is not None:
        raise HTTPException(409, "Wait for or cancel active indexing jobs before migration")
    active_migration = await session.scalar(
        select(VectorModelMigration.id)
        .where(
            VectorModelMigration.knowledge_base_id == kb.id,
            VectorModelMigration.status.in_(("pending", "building")),
        )
        .limit(1)
    )
    if active_migration is not None:
        raise HTTPException(409, "A model migration is already active")
    if kb.provider == body.provider and kb.model == body.model and kb.dimension == body.dimension:
        raise HTTPException(422, "Target embedding configuration matches the current model")
    settings = get_settings()
    if not embedding_provider_is_authorized(
        body.provider,
        settings.embedding_ollama_url,
        body.external_embedding_authorized,
    ):
        raise HTTPException(403, "Target embedding provider is not authorized")
    if body.provider == "openai":
        source_metadata = (
            await session.scalars(
                select(StorageObject.metadata_)
                .join(IndexedDocument, IndexedDocument.storage_object_id == StorageObject.id)
                .where(
                    IndexedDocument.knowledge_base_id == kb.id,
                    IndexedDocument.status == "completed",
                    IndexedDocument.version > 0,
                    StorageObject.deleted_at.is_(None),
                )
            )
        ).all()
        if any(
            metadata.get("external_embedding_allowed") is not True for metadata in source_metadata
        ):
            raise HTTPException(
                403,
                "Every indexed source must explicitly authorize external embedding",
            )

    migration_id = uuid4()
    target_collection = f"core_kb_{uuid4().hex}"
    target_cost = (
        body.cost_per_million_tokens_micros
        if body.cost_per_million_tokens_micros is not None
        else 20_000
        if body.provider == "openai"
        else 0
    )
    migration = VectorModelMigration(
        id=migration_id,
        workspace_id=workspace_id,
        knowledge_base_id=kb.id,
        requested_by_user_id=context.membership.user_id if context.membership else None,
        source_collection=kb.collection,
        target_collection=target_collection,
        target_provider=body.provider,
        target_model=body.model,
        target_dimension=body.dimension,
        target_external_embedding_authorized=body.external_embedding_authorized,
        target_cost_per_million_tokens_micros=target_cost,
        status="pending",
        cleanup_status="not_needed",
    )
    session.add(migration)
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "knowledge_base.model_migration_requested",
            migration.id,
        )
    )
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(409, "A model migration is already active") from exc
    try:
        celery_app.send_task(  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
            "platform_api.tasks.vector_migration.migrate_vector_model",
            args=[str(migration.id)],
        )
    except Exception as exc:
        raise HTTPException(503, "Migration queue unavailable; migration remains pending") from exc
    return _model_migration_view(migration)


@router.get("/{kb_id}/model-migrations")
async def list_vector_model_migrations(
    workspace_id: UUID,
    kb_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _kb(session, workspace_id, kb_id)
    migrations = list(
        (
            await session.scalars(
                select(VectorModelMigration)
                .where(
                    VectorModelMigration.workspace_id == workspace_id,
                    VectorModelMigration.knowledge_base_id == kb_id,
                )
                .order_by(VectorModelMigration.created_at.desc())
                .limit(20)
            )
        ).all()
    )
    return {"items": [_model_migration_view(migration) for migration in migrations]}


@router.get("/{kb_id}/documents")
async def list_documents(
    workspace_id: UUID,
    kb_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _kb(session, workspace_id, kb_id)
    rows = (
        (
            await session.execute(
                select(IndexedDocument)
                .where(
                    IndexedDocument.workspace_id == workspace_id,
                    IndexedDocument.knowledge_base_id == kb_id,
                    document_access_filter(workspace_id, context),
                )
                .order_by(IndexedDocument.created_at.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    return {
        "items": [
            {
                "id": row.id,
                "storage_object_id": row.storage_object_id,
                "status": row.status,
                "version": row.version,
                "chunk_count": row.chunk_count,
                "owner_user_id": row.owner_user_id,
                "can_manage_access": _can_manage_document(row, context),
            }
            for row in rows
        ]
    }


@router.get("/{kb_id}/jobs")
async def list_jobs(
    workspace_id: UUID,
    kb_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _kb(session, workspace_id, kb_id)
    rows = (
        (
            await session.execute(
                select(IndexingJob)
                .where(
                    IndexingJob.workspace_id == workspace_id,
                    IndexingJob.knowledge_base_id == kb_id,
                    IndexingJob.document_id.in_(
                        select(IndexedDocument.id).where(
                            IndexedDocument.workspace_id == workspace_id,
                            IndexedDocument.knowledge_base_id == kb_id,
                            document_access_filter(workspace_id, context),
                        )
                    ),
                )
                .order_by(IndexingJob.created_at.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    return {
        "items": [
            {
                "id": row.id,
                "document_id": row.document_id,
                "status": row.status,
                "processed_chunks": row.processed_chunks,
                "total_chunks": row.total_chunks,
                "error_type": row.error_type,
            }
            for row in rows
        ]
    }


@router.get("/{kb_id}/usage")
async def get_embedding_usage(
    workspace_id: UUID,
    kb_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _kb(session, workspace_id, kb_id)
    workspace = await session.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(404, "Workspace not found")
    token_limit, budget_micros = workspace_embedding_quota(workspace)
    now = datetime.now(UTC)
    month_start = datetime(now.year, now.month, 1, tzinfo=UTC)
    used_tokens = int(
        await session.scalar(
            select(func.coalesce(func.sum(EmbeddingUsage.input_tokens), 0)).where(
                EmbeddingUsage.workspace_id == workspace_id,
                EmbeddingUsage.created_at >= month_start,
                EmbeddingUsage.status.in_(("reserved", "completed", "unknown")),
            )
        )
        or 0
    )
    used_cost = int(
        await session.scalar(
            select(func.coalesce(func.sum(EmbeddingUsage.cost_micros), 0)).where(
                EmbeddingUsage.workspace_id == workspace_id,
                EmbeddingUsage.created_at >= month_start,
                EmbeddingUsage.status.in_(("reserved", "completed", "unknown")),
            )
        )
        or 0
    )
    rows = (
        await session.scalars(
            select(EmbeddingUsage)
            .where(
                EmbeddingUsage.workspace_id == workspace_id,
                EmbeddingUsage.knowledge_base_id == kb_id,
            )
            .order_by(EmbeddingUsage.created_at.desc())
            .limit(50)
        )
    ).all()
    return {
        "quota": {
            "monthly_token_limit": token_limit,
            "monthly_budget_micros": budget_micros,
        },
        "month_to_date": {
            "estimated_input_tokens": used_tokens,
            "estimated_cost_micros": used_cost,
        },
        "items": [
            {
                "provider": row.provider,
                "model": row.model,
                "estimated_input_tokens": row.input_tokens,
                "estimated_cost_micros": row.cost_micros,
                "status": row.status,
                "error_type": row.error_type,
                "created_at": row.created_at,
            }
            for row in rows
        ],
    }


@router.get("/{kb_id}/index-stats")
async def get_index_stats(
    workspace_id: UUID,
    kb_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id)
    point_filter: dict[str, object] = {
        "must": [
            {"key": "workspace_id", "match": {"value": str(workspace_id)}},
            {"key": "knowledge_base_id", "match": {"value": str(kb_id)}},
        ]
    }
    if "members.update" not in context.permissions:
        if context.membership is None:
            point_count = 0
        else:
            point_filter["should"] = [
                {
                    "key": "owner_user_id",
                    "match": {"value": str(context.membership.user_id)},
                },
                {
                    "key": "granted_user_ids",
                    "match": {"value": str(context.membership.user_id)},
                },
            ]
            try:
                point_count = await QdrantIndex().count_points(kb.collection, point_filter)
            except VectorOperationError as exc:
                raise HTTPException(503, str(exc)) from exc
    else:
        try:
            point_count = await QdrantIndex().count_points(kb.collection, point_filter)
        except VectorOperationError as exc:
            raise HTTPException(503, str(exc)) from exc
    return {
        "provider": kb.provider,
        "model": kb.model,
        "dimension": kb.dimension,
        "point_count": point_count,
    }


@router.put("/{kb_id}/quota")
async def update_embedding_quota(
    workspace_id: UUID,
    kb_id: UUID,
    body: EmbeddingQuotaUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _kb(session, workspace_id, kb_id)
    if "members.update" not in context.permissions:
        raise HTTPException(403, "Workspace member-management permission required")
    workspace = await session.scalar(
        select(Workspace).where(Workspace.id == workspace_id).with_for_update()
    )
    if workspace is None:
        raise HTTPException(404, "Workspace not found")
    settings = dict(workspace.settings)
    settings["embedding_quota"] = body.model_dump()
    workspace.settings = settings
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "workspace.embedding_quota_updated",
            workspace_id,
            "workspace",
        )
    )
    await session.commit()
    return {"quota": body.model_dump()}


@router.get("/{kb_id}/snapshots")
async def list_index_snapshots(
    workspace_id: UUID,
    kb_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _kb(session, workspace_id, kb_id)
    rows = (
        await session.scalars(
            select(IndexSnapshot)
            .where(
                IndexSnapshot.workspace_id == workspace_id,
                IndexSnapshot.knowledge_base_id == kb_id,
            )
            .order_by(IndexSnapshot.created_at.desc())
            .limit(100)
        )
    ).all()
    return {"items": [_snapshot_view(row) for row in rows]}


@router.post("/{kb_id}/snapshots", status_code=201)
async def create_index_snapshot(
    workspace_id: UUID,
    kb_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    active_job = await session.scalar(
        select(IndexingJob.id).where(
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.knowledge_base_id == kb_id,
            IndexingJob.status.in_(
                ["pending", "extracting", "chunking", "embedding", "indexing", "verifying"]
            ),
        )
    )
    if active_job is not None:
        raise HTTPException(409, "Wait for indexing jobs to finish before snapshotting")
    index = QdrantIndex()
    try:
        point_count = await index.count_points(kb.collection)
        result = await index.create_snapshot(kb.collection)
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    snapshot_name = result.get("name")
    if not isinstance(snapshot_name, str) or not snapshot_name:
        raise HTTPException(503, "Snapshot provider returned invalid metadata")
    size = result.get("size")
    checksum = result.get("checksum")
    snapshot = IndexSnapshot(
        workspace_id=workspace_id,
        knowledge_base_id=kb.id,
        snapshot_name=snapshot_name,
        point_count=point_count,
        size_bytes=size if isinstance(size, int) else None,
        checksum=checksum if isinstance(checksum, str) else None,
        created_by_user_id=context.membership.user_id if context.membership else None,
    )
    session.add(snapshot)
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "knowledge_base.snapshot_created",
            snapshot.id,
            "index_snapshot",
        )
    )
    await session.commit()
    return _snapshot_view(snapshot)


@router.post("/{kb_id}/snapshots/{snapshot_id}/restore")
async def restore_index_snapshot(
    workspace_id: UUID,
    kb_id: UUID,
    snapshot_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    snapshot = await session.scalar(
        select(IndexSnapshot).where(
            IndexSnapshot.id == snapshot_id,
            IndexSnapshot.workspace_id == workspace_id,
            IndexSnapshot.knowledge_base_id == kb_id,
        )
    )
    if snapshot is None:
        raise HTTPException(404, "Index snapshot not found")
    active_job = await session.scalar(
        select(IndexingJob.id).where(
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.knowledge_base_id == kb_id,
            IndexingJob.status.in_(
                ["pending", "extracting", "chunking", "embedding", "indexing", "verifying"]
            ),
        )
    )
    if active_job is not None:
        raise HTTPException(409, "Wait for indexing jobs to finish before restore")
    if await _active_model_migration(session, kb.id) is not None:
        raise HTTPException(409, "Wait for the active model migration before restore")
    index = QdrantIndex()
    try:
        await index.restore_snapshot(kb.collection, snapshot.snapshot_name, snapshot.checksum)
        restored_points = await index.count_points(kb.collection)
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    if restored_points != snapshot.point_count:
        raise HTTPException(503, "Restored index failed point-count integrity verification")
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "knowledge_base.snapshot_restored",
            snapshot.id,
            "index_snapshot",
        )
    )
    await session.commit()
    return {"snapshot": _snapshot_view(snapshot), "restored_point_count": restored_points}


@router.get("/{kb_id}/documents/{document_id}/chunks")
async def list_chunks(
    workspace_id: UUID,
    kb_id: UUID,
    document_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    document = await _document(session, workspace_id, kb_id, document_id, context)
    rows = (
        (
            await session.execute(
                select(IndexedChunk)
                .where(
                    IndexedChunk.workspace_id == workspace_id,
                    IndexedChunk.document_id == document_id,
                    IndexedChunk.version == document.version,
                )
                .order_by(IndexedChunk.ordinal)
                .limit(200)
            )
        )
        .scalars()
        .all()
    )
    return {
        "items": [
            {
                "id": row.id,
                "ordinal": row.ordinal,
                "text": row.text,
                "source_start": row.source_start,
                "source_end": row.source_end,
            }
            for row in rows
        ]
    }


@router.get("/{kb_id}/documents/{document_id}/grants")
async def list_document_grants(
    workspace_id: UUID,
    kb_id: UUID,
    document_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    document = await _document(session, workspace_id, kb_id, document_id, context)
    if not _can_manage_document(document, context):
        raise HTTPException(403, "Document access management permission required")
    user_ids = (
        await session.scalars(
            select(IndexedDocumentGrant.user_id)
            .where(IndexedDocumentGrant.document_id == document.id)
            .order_by(IndexedDocumentGrant.user_id)
        )
    ).all()
    return {"owner_user_id": document.owner_user_id, "user_ids": list(user_ids)}


@router.put("/{kb_id}/documents/{document_id}/grants")
async def replace_document_grants(
    workspace_id: UUID,
    kb_id: UUID,
    document_id: UUID,
    body: DocumentGrantUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    document = await session.scalar(
        select(IndexedDocument)
        .where(
            IndexedDocument.workspace_id == workspace_id,
            IndexedDocument.knowledge_base_id == kb_id,
            IndexedDocument.id == document_id,
        )
        .with_for_update()
    )
    if document is None:
        raise HTTPException(404, "Document not found")
    if not _can_manage_document(document, context):
        raise HTTPException(403, "Document access management permission required")
    if len(set(body.user_ids)) != len(body.user_ids):
        raise HTTPException(422, "Duplicate user IDs are not allowed")
    if body.user_ids:
        active_user_rows = await session.scalars(
            select(WorkspaceMembership.user_id).where(
                WorkspaceMembership.workspace_id == workspace_id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
                WorkspaceMembership.user_id.in_(body.user_ids),
            )
        )
        active_user_ids: set[UUID] = set(active_user_rows.all())
    else:
        active_user_ids = set()
    if active_user_ids != set(body.user_ids):
        raise HTTPException(422, "Every granted user must be an active workspace member")
    kb = await _kb(session, workspace_id, kb_id)
    migration = await _active_model_migration(session, kb.id)
    await session.execute(
        delete(IndexedDocumentGrant).where(IndexedDocumentGrant.document_id == document.id)
    )
    session.add_all(
        IndexedDocumentGrant(
            workspace_id=workspace_id,
            document_id=document.id,
            user_id=user_id,
        )
        for user_id in body.user_ids
    )
    await session.flush()
    try:
        await QdrantIndex().set_document_access(
            kb.collection, document.id, document.owner_user_id, body.user_ids
        )
        if migration is not None:
            await QdrantIndex().set_document_access(
                migration.target_collection,
                document.id,
                document.owner_user_id,
                body.user_ids,
            )
    except VectorOperationError as exc:
        await session.rollback()
        raise HTTPException(503, str(exc)) from exc
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "indexed_document.access_updated",
            document.id,
            "indexed_document",
        )
    )
    await session.commit()
    return {"owner_user_id": document.owner_user_id, "user_ids": body.user_ids}


@router.post("/{kb_id}/search")
async def search_knowledge_base(
    workspace_id: UUID,
    kb_id: UUID,
    body: SearchQuery,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id)
    if kb.status != "active":
        raise HTTPException(409, "Knowledge base is archived")
    if not embedding_provider_is_authorized(
        kb.provider,
        get_settings().embedding_ollama_url,
        kb.external_embedding_authorized,
    ):
        raise HTTPException(403, "External query embedding is not authorized")
    if body.document_id:
        document = await session.scalar(
            select(IndexedDocument).where(
                IndexedDocument.workspace_id == workspace_id,
                IndexedDocument.knowledge_base_id == kb_id,
                IndexedDocument.id == body.document_id,
                IndexedDocument.status == "completed",
                IndexedDocument.storage_object_id == StorageObject.id,
                StorageObject.workspace_id == workspace_id,
                StorageObject.deleted_at.is_(None),
                document_access_filter(workspace_id, context),
            )
        )
        if document is None:
            raise HTTPException(404, "Document not found")
    try:
        vector = (await embed_with_quota(session, embedding_configuration(kb), [body.query]))[0]
        result = await QdrantIndex().search(
            kb.collection,
            vector,
            workspace_id,
            body.top_k,
            body.document_id,
            context.membership.user_id if context.membership else None,
            "members.update" in context.permissions,
        )
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    raw = result.get("result")
    hits = cast(list[dict[str, object]], raw) if isinstance(raw, list) else []
    candidates: list[tuple[dict[str, object], str, int]] = []
    for hit in hits:
        payload_obj = hit.get("payload")
        if not isinstance(payload_obj, dict):
            continue
        payload = cast(dict[str, object], payload_obj)
        document_value = payload.get("document_id")
        version = payload.get("version")
        score = hit.get("score")
        if (
            not isinstance(document_value, str)
            or not isinstance(version, int)
            or not isinstance(score, (int, float))
            or score < body.score_threshold
        ):
            continue
        try:
            UUID(document_value)
        except ValueError:
            continue
        candidates.append((hit, document_value, version))
    document_ids = {UUID(item[1]) for item in candidates}
    documents = (
        (
            await session.execute(
                select(IndexedDocument).where(
                    IndexedDocument.workspace_id == workspace_id,
                    IndexedDocument.knowledge_base_id == kb_id,
                    IndexedDocument.id.in_(document_ids),
                    IndexedDocument.status == "completed",
                    IndexedDocument.storage_object_id == StorageObject.id,
                    StorageObject.workspace_id == workspace_id,
                    StorageObject.deleted_at.is_(None),
                    document_access_filter(workspace_id, context),
                )
            )
        )
        .scalars()
        .all()
    )
    allowed = {str(row.id): row.version for row in documents}
    return {
        "items": [
            hit for hit, document_id, version in candidates if allowed.get(document_id) == version
        ]
    }


class IndexRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    storage_object_id: UUID


async def _record_queue_unavailable(
    session: AsyncSession, workspace_id: UUID, kb_id: UUID, job_id: UUID
) -> None:
    # A worker may already have claimed a job if publish acknowledgement was lost.
    await session.execute(
        update(IndexingJob)
        .where(
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.knowledge_base_id == kb_id,
            IndexingJob.id == job_id,
            IndexingJob.status == "pending",
        )
        .values(error_type="queue_unavailable")
    )
    await session.commit()


@router.post("/{kb_id}/index", status_code=202)
async def start_indexing(
    workspace_id: UUID,
    kb_id: UUID,
    body: IndexRequest,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    if kb.status != "active":
        raise HTTPException(409, "Knowledge base is archived")
    if await _active_model_migration(session, kb.id) is not None:
        raise HTTPException(409, "Wait for the active model migration before indexing")
    obj = await session.scalar(
        select(StorageObject).where(
            StorageObject.id == body.storage_object_id,
            StorageObject.workspace_id == workspace_id,
            StorageObject.deleted_at.is_(None),
        )
    )
    if obj is None:
        raise HTTPException(404, "Storage object not found")
    if obj.byte_size > 20 * 1024 * 1024:
        raise HTTPException(413, "Document exceeds indexing limit")
    document = await session.scalar(
        select(IndexedDocument).where(
            IndexedDocument.workspace_id == workspace_id,
            IndexedDocument.knowledge_base_id == kb_id,
            IndexedDocument.storage_object_id == obj.id,
        )
    )
    if document is None:
        document = IndexedDocument(
            id=uuid4(),
            workspace_id=workspace_id,
            knowledge_base_id=kb_id,
            storage_object_id=obj.id,
            owner_user_id=context.membership.user_id if context.membership else None,
        )
        session.add(document)
    elif not _can_manage_document(document, context):
        raise HTTPException(403, "Document indexing permission required")
    active = await session.scalar(
        select(IndexingJob).where(
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.document_id == document.id,
            IndexingJob.status.in_(
                ["pending", "extracting", "chunking", "embedding", "indexing", "verifying"]
            ),
        )
    )
    if active:
        return {"job_id": active.id, "status": active.status, "error_type": active.error_type}
    job = IndexingJob(
        id=uuid4(), workspace_id=workspace_id, knowledge_base_id=kb_id, document_id=document.id
    )
    session.add(job)
    session.add(_audit(workspace_id, context, request, "knowledge_base.index_requested", kb_id))
    await session.commit()
    try:
        celery_app.send_task(  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
            "platform_api.tasks.vector_indexing.index_document",
            args=[str(job.id)],
            # Job results are persisted in PostgreSQL; don't block the API on Celery results.
            ignore_result=True,
            retry=False,
        )
    except Exception as exc:
        await _record_queue_unavailable(session, workspace_id, kb_id, job.id)
        raise HTTPException(503, "Indexing queue unavailable; job remains pending") from exc
    return {"job_id": job.id, "status": job.status}


@router.post("/{kb_id}/jobs/{job_id}/retry", status_code=202)
async def retry_job(
    workspace_id: UUID,
    kb_id: UUID,
    job_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    if await _active_model_migration(session, kb.id) is not None:
        raise HTTPException(409, "Wait for the active model migration before retrying")
    job = await session.scalar(
        select(IndexingJob)
        .where(
            IndexingJob.id == job_id,
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.knowledge_base_id == kb_id,
        )
        .with_for_update()
    )
    if job is None:
        raise HTTPException(404, "Indexing job not found")
    document = await session.get(IndexedDocument, job.document_id)
    if document is None or not _can_manage_document(document, context):
        raise HTTPException(404, "Indexing job not found")
    if job.status not in {"pending", "failed"}:
        raise HTTPException(409, "Job is not retryable")
    job.status = "pending"
    job.error_type = None
    await session.commit()
    try:
        celery_app.send_task(  # pyright: ignore[reportUnknownMemberType] -- Celery stubs use Unknown
            "platform_api.tasks.vector_indexing.index_document",
            args=[str(job.id)],
            # Job results are persisted in PostgreSQL; don't block the API on Celery results.
            ignore_result=True,
            retry=False,
        )
    except Exception as exc:
        await _record_queue_unavailable(session, workspace_id, kb_id, job.id)
        raise HTTPException(503, "Indexing queue unavailable; job remains pending") from exc
    return {"job_id": job.id, "status": job.status}


@router.delete("/{kb_id}", status_code=204)
async def delete_knowledge_base(
    workspace_id: UUID,
    kb_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.delete")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    active = await session.scalar(
        select(IndexingJob).where(
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.knowledge_base_id == kb_id,
            IndexingJob.status.in_(
                ["pending", "extracting", "chunking", "embedding", "indexing", "verifying"]
            ),
        )
    )
    if active:
        raise HTTPException(409, "Cancel active indexing jobs before deletion")
    if await _active_model_migration(session, kb.id) is not None:
        raise HTTPException(409, "Wait for the active model migration before deletion")
    pending_cleanup = await session.scalar(
        select(VectorModelMigration.id)
        .where(
            VectorModelMigration.knowledge_base_id == kb.id,
            VectorModelMigration.cleanup_status.in_(("pending", "failed")),
        )
        .limit(1)
    )
    if pending_cleanup is not None:
        raise HTTPException(409, "Wait for model migration cleanup before deletion")
    try:
        await QdrantIndex().delete_collection(kb.collection)
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    await session.delete(kb)
    session.add(_audit(workspace_id, context, request, "knowledge_base.deleted", kb_id))
    await session.commit()


@router.delete("/{kb_id}/documents/{document_id}", status_code=204)
async def delete_indexed_document(
    workspace_id: UUID,
    kb_id: UUID,
    document_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.delete")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    kb = await _kb(session, workspace_id, kb_id, for_update=True)
    document = await session.scalar(
        select(IndexedDocument).where(
            IndexedDocument.workspace_id == workspace_id,
            IndexedDocument.knowledge_base_id == kb_id,
            IndexedDocument.id == document_id,
        )
    )
    if document is None:
        raise HTTPException(404, "Document not found")
    if not _can_manage_document(document, context):
        raise HTTPException(404, "Document not found")
    if await _active_model_migration(session, kb.id) is not None:
        raise HTTPException(409, "Wait for the active model migration before document deletion")
    active = await session.scalar(
        select(IndexingJob).where(
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.document_id == document_id,
            IndexingJob.status.in_(
                ["pending", "extracting", "chunking", "embedding", "indexing", "verifying"]
            ),
        )
    )
    if active:
        raise HTTPException(409, "Cancel active indexing job before deletion")
    try:
        await QdrantIndex().delete_document(kb.collection, document_id)
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    await session.delete(document)
    await session.commit()


@router.post("/{kb_id}/jobs/{job_id}/cancel")
async def cancel_job(
    workspace_id: UUID,
    kb_id: UUID,
    job_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    job = await session.scalar(
        select(IndexingJob)
        .where(
            IndexingJob.id == job_id,
            IndexingJob.workspace_id == workspace_id,
            IndexingJob.knowledge_base_id == kb_id,
        )
        .with_for_update()
    )
    if job is None:
        raise HTTPException(404, "Indexing job not found")
    document = await session.get(IndexedDocument, job.document_id)
    if document is None or not _can_manage_document(document, context):
        raise HTTPException(404, "Indexing job not found")
    if job.status in {"completed", "failed", "cancelled"}:
        raise HTTPException(409, "Job is already finished")
    job.status = "cancelled"
    job.finished_at = datetime.now(UTC)
    await session.commit()
    return {"job_id": job.id, "status": job.status}
