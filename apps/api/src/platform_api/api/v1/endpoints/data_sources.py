from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import CrossWorkspaceReference, ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.connector import Credential, DataSource
from ....repositories.resources import ConnectorRepository, DataSourceRepository
from ....schemas.resources import DataSourceCreate, DataSourceResponse, DataSourceUpdate

router = APIRouter(prefix="/workspaces/{workspace_id}/data-sources", tags=["data-sources"])


@router.get("")
async def list_sources(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows, total = await DataSourceRepository(session).list(workspace_id, page, page_size, search)
    return {
        "data": [DataSourceResponse.model_validate(row).model_dump(mode="json") for row in rows],
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("", status_code=201)
async def create_source(
    workspace_id: UUID,
    payload: DataSourceCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("data_sources.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if await ConnectorRepository(session).get(payload.connector_id) is None:
        raise ResourceNotFound("The requested connector was not found.")
    if payload.credential_id:
        if "credentials.use" not in context.permissions:
            raise HTTPException(
                status_code=403,
                detail="Credential use permission is required to attach a credential.",
            )
        credential = await session.scalar(
            select(Credential).where(Credential.id == payload.credential_id)
        )
        if credential is None:
            raise ResourceNotFound("The requested credential was not found.")
        if credential.workspace_id != workspace_id:
            raise CrossWorkspaceReference("The credential does not belong to this workspace.")
        if credential.status != "active":
            raise HTTPException(
                status_code=409,
                detail="The requested credential is not active.",
            )
    source = DataSource(workspace_id=workspace_id, **payload.model_dump())
    session.add(source)
    await session.commit()
    await session.refresh(source)
    return {
        "data": DataSourceResponse.model_validate(source).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}")
async def get_source(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source = await DataSourceRepository(session).get(workspace_id, source_id)
    if source is None:
        raise ResourceNotFound("The requested data source was not found.")
    return {
        "data": DataSourceResponse.model_validate(source).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.patch("/{source_id}")
async def update_source(
    workspace_id: UUID,
    source_id: UUID,
    payload: DataSourceUpdate,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source = await DataSourceRepository(session).get(workspace_id, source_id)
    if source is None:
        raise ResourceNotFound("The requested data source was not found.")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(source, field, value)
    await session.commit()
    await session.refresh(source)
    return {
        "data": DataSourceResponse.model_validate(source).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.delete("/{source_id}", status_code=204)
async def delete_source(
    workspace_id: UUID,
    source_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.delete")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    source = await DataSourceRepository(session).get(workspace_id, source_id)
    if source is None:
        raise ResourceNotFound("The requested data source was not found.")
    from datetime import UTC, datetime

    source.deleted_at = datetime.now(UTC)
    await session.commit()
