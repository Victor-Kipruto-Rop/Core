from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog

router = APIRouter(prefix="/workspaces/{workspace_id}/audit-logs", tags=["audit-logs"])


@router.get("")
async def list_audit_logs(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("audit_logs.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    action: str | None = Query(None, min_length=1, max_length=100),
    outcome: str | None = Query(None, min_length=1, max_length=32),
    request_id: str | None = Query(None, min_length=1, max_length=64),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    filters = [AuditLog.workspace_id == workspace_id]
    for column, value in (
        (AuditLog.action, action),
        (AuditLog.outcome, outcome),
        (AuditLog.request_id, request_id),
    ):
        if value is not None:
            filters.append(column == value)
    rows = list(
        (
            await session.execute(
                select(AuditLog)
                .where(*filters)
                .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).scalars()
    )
    total = int(
        await session.scalar(select(func.count()).select_from(AuditLog).where(*filters)) or 0
    )
    data = [
        {
            "id": str(row.id),
            "workspace_id": str(row.workspace_id),
            "actor_type": row.actor_type,
            "action": row.action,
            "resource_type": row.resource_type,
            "resource_id": str(row.resource_id),
            "outcome": row.outcome,
            "request_id": row.request_id,
            "created_at": row.created_at.isoformat(),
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
