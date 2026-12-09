from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.dataset import Dataset, DatasetVersion

router = APIRouter(tags=["datasets"])


@router.get("/workspaces/{workspace_id}/datasets")
async def list_datasets(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    statement = select(Dataset).where(Dataset.workspace_id == workspace_id)
    count_statement = (
        select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace_id)
    )
    if search:
        pattern = f"%{search}%"
        statement = statement.where(Dataset.name.ilike(pattern))
        count_statement = count_statement.where(Dataset.name.ilike(pattern))
    rows = list(
        (
            await session.execute(
                statement.order_by(Dataset.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).scalars()
    )
    total = int((await session.execute(count_statement)).scalar_one())
    data = [
        {
            "id": str(row.id),
            "workspace_id": str(row.workspace_id),
            "name": row.name,
            "description": row.description,
            "dataset_type": row.dataset_type,
            "storage_layer": row.storage_layer,
            "data_source_id": str(row.data_source_id) if row.data_source_id else None,
            "schema_definition": row.schema_definition,
            "record_count": row.record_count,
            "size_bytes": row.size_bytes,
            "classification": row.classification,
            "status": row.status,
            "created_at": row.created_at.isoformat(),
            "updated_at": row.updated_at.isoformat(),
        }
        for row in rows
    ]
    return {
        "data": data,
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/datasets/{dataset_id}")
async def get_dataset(
    workspace_id: UUID,
    dataset_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == workspace_id)
    )
    if row is None:
        raise ResourceNotFound("The requested dataset was not found.")
    data = {
        "id": str(row.id),
        "workspace_id": str(row.workspace_id),
        "name": row.name,
        "description": row.description,
        "dataset_type": row.dataset_type,
        "storage_layer": row.storage_layer,
        "data_source_id": str(row.data_source_id) if row.data_source_id else None,
        "schema_definition": row.schema_definition,
        "record_count": row.record_count,
        "size_bytes": row.size_bytes,
        "classification": row.classification,
        "status": row.status,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/datasets/{dataset_id}/versions")
async def list_dataset_versions(
    workspace_id: UUID,
    dataset_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await session.scalar(
        select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == workspace_id)
    )
    if dataset is None:
        raise ResourceNotFound("The requested dataset was not found.")
    rows = list(
        (
            await session.execute(
                select(DatasetVersion)
                .where(
                    DatasetVersion.dataset_id == dataset_id,
                    DatasetVersion.workspace_id == workspace_id,
                )
                .order_by(DatasetVersion.version_number.desc())
            )
        ).scalars()
    )
    data = [
        {
            "id": str(row.id),
            "workspace_id": str(row.workspace_id),
            "dataset_id": str(row.dataset_id),
            "version_number": row.version_number,
            "pipeline_run_id": str(row.pipeline_run_id) if row.pipeline_run_id else None,
            "schema_definition": row.schema_definition,
            "checksum": row.checksum,
            "record_count": row.record_count,
            "size_bytes": row.size_bytes,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
