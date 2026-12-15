from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from opentelemetry import trace
from platform_shared.logging import request_workspace_id
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.session import get_db_session
from ..models.auth import Permission, Role, RolePermission
from ..models.core import User, Workspace, WorkspaceMembership
from .auth import Principal, get_principal


@dataclass(frozen=True)
class WorkspaceContext:
    principal: Principal
    workspace: Workspace
    membership: WorkspaceMembership | None
    role: Role | None
    permissions: frozenset[str]
    correlation_id: str


async def get_workspace_context(
    workspace_id: UUID,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> WorkspaceContext:
    return await _resolve_workspace_context(
        workspace_id,
        request,
        principal,
        session,
        allow_suspended=False,
    )


async def get_workspace_lifecycle_context(
    workspace_id: UUID,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> WorkspaceContext:
    return await _resolve_workspace_context(
        workspace_id,
        request,
        principal,
        session,
        allow_suspended=True,
    )


async def _resolve_workspace_context(
    workspace_id: UUID,
    request: Request,
    principal: Principal,
    session: AsyncSession,
    *,
    allow_suspended: bool,
) -> WorkspaceContext:
    workspace = await session.scalar(
        select(Workspace).where(
            Workspace.id == workspace_id,
            Workspace.deleted_at.is_(None),
        )
    )
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    if workspace.status != "active" and not allow_suspended:
        raise HTTPException(status_code=403, detail="Workspace is unavailable")

    if principal.principal_type == "api_key":
        if principal.workspace_id != str(workspace_id):
            raise HTTPException(
                status_code=403,
                detail="API key is not authorized for this workspace",
            )
        return WorkspaceContext(
            principal=principal,
            workspace=workspace,
            membership=None,
            role=None,
            permissions=principal.permission_keys,
            correlation_id=getattr(request.state, "correlation_id", "unknown"),
        )

    user = await session.scalar(
        select(User).where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
    )
    if user is None:
        raise HTTPException(status_code=403, detail="Application identity is not synchronized")
    if user.status != "active" or user.disabled_at is not None:
        raise HTTPException(status_code=403, detail="Application identity is disabled")
    membership = await session.scalar(
        select(WorkspaceMembership).where(
            WorkspaceMembership.workspace_id == workspace_id,
            WorkspaceMembership.user_id == user.id,
            WorkspaceMembership.status == "active",
            WorkspaceMembership.suspended_at.is_(None),
        )
    )
    if membership is None:
        raise HTTPException(status_code=403, detail="Workspace membership required")

    role = None
    if membership.role_id:
        role = await session.scalar(
            select(Role).where(
                Role.id == membership.role_id,
                or_(Role.workspace_id.is_(None), Role.workspace_id == workspace_id),
            )
        )
    elif membership.role:
        role = await session.scalar(
            select(Role).where(
                Role.workspace_id.is_(None),
                Role.key == membership.role,
            )
        )
    if role is None:
        raise HTTPException(status_code=403, detail="Workspace role is unavailable")
    permissions = frozenset(
        (
            await session.execute(
                select(Permission.key)
                .join(RolePermission, RolePermission.permission_id == Permission.id)
                .where(RolePermission.role_id == role.id)
            )
        ).scalars()
    )
    return WorkspaceContext(
        principal=principal,
        workspace=workspace,
        membership=membership,
        role=role,
        permissions=permissions,
        correlation_id=getattr(request.state, "correlation_id", "unknown"),
    )


def require_workspace_permission(
    permission_key: str,
    *,
    allow_suspended: bool = False,
) -> Callable[..., object]:
    context_provider = get_workspace_lifecycle_context if allow_suspended else get_workspace_context

    async def dependency(
        context: WorkspaceContext = Depends(context_provider),
    ) -> WorkspaceContext:
        if permission_key not in context.permissions:
            raise HTTPException(status_code=403, detail="Workspace permission required")
        request_workspace_id.set(str(context.workspace.id))
        span = trace.get_current_span()
        if span.is_recording():
            span.set_attribute("workspace_id", str(context.workspace.id))
        return context

    return dependency
