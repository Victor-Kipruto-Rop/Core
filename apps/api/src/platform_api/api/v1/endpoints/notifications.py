"""Authenticated workspace notification inbox endpoints."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Annotated, Literal, Protocol, cast
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from fastapi.responses import StreamingResponse
from platform_shared import get_settings
from sqlalchemy import func, or_, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.notification import Notification

router = APIRouter(tags=["notifications"])
InboxContext = Annotated[WorkspaceContext, Depends(require_workspace_permission("workspace.read"))]
StreamInboxContext = Annotated[
    WorkspaceContext,
    Depends(require_workspace_permission("workspace.read"), scope="function"),
]
DbSession = Annotated[AsyncSession, Depends(get_db_session)]
WorkspaceId = Annotated[UUID, Path()]
_NOTIFICATION_CHANNEL = "notification_created"
_NOTIFICATION_POLL_INTERVAL_SECONDS = 15


class _NotificationConnection(Protocol):
    def is_closed(self) -> bool: ...

    async def add_listener(
        self,
        channel: str,
        callback: Callable[[object, int, str, str], None],
    ) -> None: ...

    async def remove_listener(
        self,
        channel: str,
        callback: Callable[[object, int, str, str], None],
    ) -> None: ...

    async def close(self) -> None: ...


def _recipient_id(context: WorkspaceContext) -> UUID:
    if context.membership is None or context.principal.principal_type != "user":
        raise HTTPException(status_code=403, detail="User membership required")
    return context.membership.user_id


def _item(notification: Notification) -> dict[str, object]:
    return {
        "id": str(notification.id),
        "workspace_id": str(notification.workspace_id),
        "event_type": notification.event_type,
        "category": notification.category,
        "severity": notification.severity,
        "title": notification.title,
        "body": notification.body,
        "resource_path": notification.resource_path,
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
        "archived_at": (notification.archived_at.isoformat() if notification.archived_at else None),
        "created_at": notification.created_at.isoformat(),
    }


async def _connect_notification_listener() -> _NotificationConnection:
    dsn = make_url(get_settings().resolved_database_url).set(drivername="postgresql")
    # asyncpg does not publish a typed connection-factory signature.
    connect = cast(Callable[..., Awaitable[object]], asyncpg.connect)  # pyright: ignore[reportUnknownMemberType]
    connection = await connect(dsn=dsn.render_as_string(hide_password=False))
    return cast(_NotificationConnection, connection)


@router.get("/workspaces/{workspace_id}/notifications/stream")
async def stream_notifications(
    workspace_id: WorkspaceId,
    context: StreamInboxContext,
    request: Request,
) -> StreamingResponse:
    user_id = _recipient_id(context)
    signals: asyncio.Queue[None] = asyncio.Queue(maxsize=1)

    def on_notification(
        _connection: object,
        _process_id: int,
        _channel: str,
        payload: str,
    ) -> None:
        if payload != f"{workspace_id}:{user_id}":
            return
        try:
            signals.put_nowait(None)
        except asyncio.QueueFull:
            pass

    try:
        connection = await _connect_notification_listener()
    except (OSError, asyncpg.PostgresError) as exc:
        raise HTTPException(status_code=503, detail="Notification stream unavailable") from exc
    try:
        await connection.add_listener(_NOTIFICATION_CHANNEL, on_notification)
    except (OSError, asyncpg.PostgresError) as exc:
        await connection.close()
        raise HTTPException(status_code=503, detail="Notification stream unavailable") from exc

    async def stream():
        try:
            yield "event: refresh\ndata: {}\n\n"
            while not await request.is_disconnected():
                try:
                    await asyncio.wait_for(
                        signals.get(),
                        timeout=_NOTIFICATION_POLL_INTERVAL_SECONDS,
                    )
                except TimeoutError:
                    if connection.is_closed():
                        return
                    yield ": keepalive\n\n"
                    continue
                yield "event: refresh\ndata: {}\n\n"
        finally:
            try:
                await connection.remove_listener(_NOTIFICATION_CHANNEL, on_notification)
            finally:
                await connection.close()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/workspaces/{workspace_id}/notifications")
async def list_notifications(
    workspace_id: WorkspaceId,
    context: InboxContext,
    session: DbSession,
    unread: bool = False,
    archived: bool = False,
    category: Annotated[str | None, Query(max_length=32)] = None,
    search: Annotated[str | None, Query(min_length=1, max_length=100)] = None,
    severity: Literal["informational", "warning", "error", "critical"] | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    user_id = _recipient_id(context)
    filters = [
        Notification.workspace_id == workspace_id,
        Notification.user_id == user_id,
        Notification.archived_at.is_not(None) if archived else Notification.archived_at.is_(None),
    ]
    if unread:
        filters.append(Notification.read_at.is_(None))
    if category is not None:
        filters.append(Notification.category == category)
    if search is not None:
        escaped = search.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        term = f"%{escaped}%"
        filters.append(
            or_(
                Notification.title.ilike(term, escape="\\"),
                Notification.body.ilike(term, escape="\\"),
            )
        )
    if severity is not None:
        filters.append(Notification.severity == severity)
    total = await session.scalar(select(func.count(Notification.id)).where(*filters))
    rows = (
        await session.scalars(
            select(Notification)
            .where(*filters)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return {
        "data": {
            "items": [_item(row) for row in rows],
            "total": total or 0,
            "limit": limit,
            "offset": offset,
        }
    }


@router.get("/workspaces/{workspace_id}/notifications/unread-count")
async def unread_count(
    workspace_id: WorkspaceId, context: InboxContext, session: DbSession
) -> dict[str, object]:
    user_id = _recipient_id(context)
    count = await session.scalar(
        select(func.count(Notification.id)).where(
            Notification.workspace_id == workspace_id,
            Notification.user_id == user_id,
            Notification.read_at.is_(None),
            Notification.archived_at.is_(None),
        )
    )
    return {"data": {"count": count or 0}}


async def _owned_notification(
    session: AsyncSession, workspace_id: UUID, user_id: UUID, notification_id: UUID
) -> Notification:
    row = await session.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.workspace_id == workspace_id,
            Notification.user_id == user_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    return row


@router.patch("/workspaces/{workspace_id}/notifications/{notification_id}/read")
async def mark_read(
    workspace_id: WorkspaceId,
    notification_id: UUID,
    context: InboxContext,
    session: DbSession,
) -> dict[str, object]:
    row = await _owned_notification(session, workspace_id, _recipient_id(context), notification_id)
    if row.read_at is None:
        row.read_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(row)
    return {"data": _item(row)}


@router.patch("/workspaces/{workspace_id}/notifications/{notification_id}/unread")
async def mark_unread(
    workspace_id: WorkspaceId,
    notification_id: UUID,
    context: InboxContext,
    session: DbSession,
) -> dict[str, object]:
    row = await _owned_notification(session, workspace_id, _recipient_id(context), notification_id)
    if row.read_at is not None:
        row.read_at = None
        await session.commit()
        await session.refresh(row)
    return {"data": _item(row)}


@router.patch("/workspaces/{workspace_id}/notifications/{notification_id}/archive")
async def archive_notification(
    workspace_id: WorkspaceId,
    notification_id: UUID,
    context: InboxContext,
    session: DbSession,
) -> dict[str, object]:
    row = await _owned_notification(session, workspace_id, _recipient_id(context), notification_id)
    if row.archived_at is None:
        row.archived_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(row)
    return {"data": _item(row)}


@router.post("/workspaces/{workspace_id}/notifications/read-all")
async def mark_all_read(
    workspace_id: WorkspaceId, context: InboxContext, session: DbSession
) -> dict[str, object]:
    user_id = _recipient_id(context)
    result = await session.execute(
        update(Notification)
        .where(
            Notification.workspace_id == workspace_id,
            Notification.user_id == user_id,
            Notification.read_at.is_(None),
            Notification.archived_at.is_(None),
        )
        .values(read_at=datetime.now(UTC))
        .returning(Notification.id)
    )
    updated = len(result.scalars().all())
    await session.commit()
    return {"data": {"updated": updated}}
