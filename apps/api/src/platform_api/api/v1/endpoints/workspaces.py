from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from ....core.auth import Principal, get_principal
from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog, OutboxEvent
from ....models.connector import DataSource
from ....models.core import User, Workspace, WorkspaceMembership
from ....models.dataset import Dataset
from ....models.pipeline import Pipeline, PipelineRun
from ....repositories.workspaces import WorkspaceRepository
from ....schemas.common import PaginatedResponse, Pagination, ResponseMeta
from ....schemas.workspaces import WorkspaceCreate, WorkspaceResponse, WorkspaceUpdate

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


@router.get("")
async def list_workspaces(
    request: Request,
    principal: Principal = Depends(get_principal),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    repository = WorkspaceRepository(session)
    if principal.principal_type == "api_key":
        if "workspace.read" not in principal.permission_keys:
            raise HTTPException(status_code=403, detail="Workspace permission required")
        try:
            workspace_id = UUID(principal.workspace_id or "")
        except ValueError:
            rows, total = [], 0
        else:
            workspace = await repository.get(workspace_id)
            matches = workspace is not None and (
                search is None or search.casefold() in workspace.name.casefold()
            )
            rows, total = ([workspace], 1) if matches and workspace else ([], 0)
    else:
        user = await session.scalar(
            select(User).where(
                User.external_identity_id == principal.subject,
                User.identity_issuer == principal.issuer,
            )
        )
        if user is None:
            rows, total = [], 0
        else:
            rows, total = await repository.list_for_user(user.id, page, page_size, search)
    return PaginatedResponse(
        data=[WorkspaceResponse.model_validate(row) for row in rows],
        pagination=Pagination(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=(total + page_size - 1) // page_size,
        ),
        meta=ResponseMeta(request_id=getattr(request.state, "correlation_id", "unknown")),
    ).model_dump(mode="json")


@router.post("", status_code=201)
async def create_workspace(
    payload: WorkspaceCreate,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    repository = WorkspaceRepository(session)
    if await repository.get_by_slug(payload.slug):
        raise ConflictError("A workspace with this slug already exists.")
    if principal.principal_type != "user":
        raise HTTPException(status_code=403, detail="A user identity is required")
    user = await session.scalar(
        select(User).where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
    )
    if user is None:
        user = User(
            external_identity_id=principal.subject,
            identity_issuer=principal.issuer,
            email=(principal.email or f"{principal.subject}@local.invalid").lower(),
            email_verified=principal.email_verified,
            display_name=principal.name or "Platform User",
            status="active",
        )
        session.add(user)
        await session.flush()
    if user.disabled_at is not None or user.status != "active":
        raise HTTPException(status_code=403, detail="Account is disabled")
    workspace = Workspace(**payload.model_dump())
    await repository.add(workspace)
    session.add(
        WorkspaceMembership(
            workspace_id=workspace.id,
            user_id=user.id,
            role="owner",
            status="active",
            joined_at=datetime.now(UTC),
        )
    )
    session.add(
        AuditLog(
            workspace_id=workspace.id,
            actor_type=principal.principal_type,
            action="workspace.created",
            resource_type="workspace",
            resource_id=workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace created",
            metadata={},
            created_at=datetime.now(UTC),
        )
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace.id,
            event_type="workspace.created",
            aggregate_type="workspace",
            aggregate_id=workspace.id,
            payload={"workspace_id": str(workspace.id), "slug": workspace.slug},
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(workspace)
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{workspace_id}")
async def get_workspace(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    workspace = await WorkspaceRepository(session).get(workspace_id)
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{workspace_id}/context")
async def get_workspace_access(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
) -> dict[str, object]:
    permissions = sorted(context.permissions)
    return {
        "data": {
            "workspace_id": str(context.workspace.id),
            "role": context.role.key if context.role else "api_key",
            "permissions": permissions,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/{workspace_id}/summary")
async def get_workspace_summary(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    permissions = context.permissions

    async def count(statement: Select[tuple[int]]) -> int:
        return int((await session.execute(statement)).scalar_one())

    summary: dict[str, int | None] = {
        "data_sources": None,
        "pipelines": None,
        "datasets": None,
        "pipeline_runs": None,
        "failed_runs": None,
    }
    if "data_sources.read" in permissions:
        summary["data_sources"] = await count(
            select(func.count())
            .select_from(DataSource)
            .where(
                DataSource.workspace_id == workspace_id,
                DataSource.deleted_at.is_(None),
            )
        )
    if "pipelines.read" in permissions:
        summary["pipelines"] = await count(
            select(func.count())
            .select_from(Pipeline)
            .where(
                Pipeline.workspace_id == workspace_id,
                Pipeline.deleted_at.is_(None),
            )
        )
        summary["pipeline_runs"] = await count(
            select(func.count())
            .select_from(PipelineRun)
            .where(PipelineRun.workspace_id == workspace_id)
        )
        summary["failed_runs"] = await count(
            select(func.count())
            .select_from(PipelineRun)
            .where(
                PipelineRun.workspace_id == workspace_id,
                PipelineRun.status == "failed",
            )
        )
    if "datasets.read" in permissions:
        summary["datasets"] = await count(
            select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace_id)
        )
    return {
        "data": summary,
        "meta": {"request_id": context.correlation_id},
    }


@router.patch("/{workspace_id}")
async def update_workspace(
    workspace_id: UUID,
    payload: WorkspaceUpdate,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    workspace = await WorkspaceRepository(session).get(workspace_id)
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(workspace, field, value)
    await session.commit()
    await session.refresh(workspace)
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
