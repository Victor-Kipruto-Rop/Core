"""Validated workspace escalation policies and recipient selection."""

from datetime import UTC, datetime, time
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.core import WorkspaceMembership
from ....models.notification import NotificationChannel, NotificationEscalationPolicy

router = APIRouter(tags=["notification escalation"])
WorkspaceId = Annotated[UUID, Path()]
Session = Annotated[AsyncSession, Depends(get_db_session)]
ReadContext = Annotated[WorkspaceContext, Depends(require_workspace_permission("workspace.read"))]
ManageContext = Annotated[
    WorkspaceContext, Depends(require_workspace_permission("notifications.manage"))
]


class EscalationLevelInput(BaseModel):
    delay_seconds: int = Field(ge=60, le=86400)
    recipient_user_ids: list[UUID] = Field(min_length=1, max_length=20)
    channel_ids: list[UUID] = Field(min_length=1, max_length=10)


class EscalationPolicyInput(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    levels: list[EscalationLevelInput] = Field(min_length=1, max_length=5)
    repeat_interval_seconds: int = Field(default=3600, ge=300, le=86400)
    timezone: str = Field(default="UTC", max_length=64)
    quiet_hours_start: time | None = None
    quiet_hours_end: time | None = None
    enabled: bool = True

    @model_validator(mode="after")
    def valid_schedule(self) -> "EscalationPolicyInput":
        if (self.quiet_hours_start is None) != (self.quiet_hours_end is None):
            raise ValueError("Both quiet-hours boundaries are required")
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Timezone must be a valid IANA zone") from exc
        delays = [level.delay_seconds for level in self.levels]
        if delays != sorted(set(delays)):
            raise ValueError("Escalation levels must have strictly increasing delays")
        return self


def _item(row: NotificationEscalationPolicy) -> dict[str, object]:
    return {
        "id": str(row.id),
        "name": row.name,
        "levels": row.levels,
        "repeat_interval_seconds": row.repeat_interval_seconds,
        "timezone": row.timezone,
        "quiet_hours_start": row.quiet_hours_start.isoformat() if row.quiet_hours_start else None,
        "quiet_hours_end": row.quiet_hours_end.isoformat() if row.quiet_hours_end else None,
        "enabled": row.enabled,
    }


def _audit(session: AsyncSession, context: WorkspaceContext, row_id: UUID, action: str) -> None:
    if context.membership is None:
        raise HTTPException(status_code=403, detail="User membership required")
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id,
            actor_type="user",
            action=action,
            resource_type="notification_escalation_policy",
            resource_id=row_id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary=action.replace("_", " "),
            metadata_={},
            created_at=datetime.now(UTC),
        )
    )


async def _validate_targets(
    session: AsyncSession, workspace_id: UUID, levels: list[EscalationLevelInput]
) -> None:
    for level in levels:
        if len(level.recipient_user_ids) != len(set(level.recipient_user_ids)):
            raise HTTPException(status_code=422, detail="Recipients must be unique")
        if len(level.channel_ids) != len(set(level.channel_ids)):
            raise HTTPException(status_code=422, detail="Channels must be unique")
        members = (
            await session.scalars(
                select(WorkspaceMembership.user_id).where(
                    WorkspaceMembership.workspace_id == workspace_id,
                    WorkspaceMembership.user_id.in_(level.recipient_user_ids),
                    WorkspaceMembership.status == "active",
                    WorkspaceMembership.suspended_at.is_(None),
                )
            )
        ).all()
        channels = (
            await session.scalars(
                select(NotificationChannel.id).where(
                    NotificationChannel.workspace_id == workspace_id,
                    NotificationChannel.id.in_(level.channel_ids),
                    NotificationChannel.enabled.is_(True),
                )
            )
        ).all()
        if set(members) != set(level.recipient_user_ids):
            raise HTTPException(status_code=422, detail="Recipients must be active members")
        if set(channels) != set(level.channel_ids):
            raise HTTPException(
                status_code=422, detail="Channels must be enabled in this workspace"
            )


async def _policy(
    session: AsyncSession, workspace_id: UUID, policy_id: UUID
) -> NotificationEscalationPolicy:
    row = await session.scalar(
        select(NotificationEscalationPolicy).where(
            NotificationEscalationPolicy.id == policy_id,
            NotificationEscalationPolicy.workspace_id == workspace_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Escalation policy not found")
    return row


@router.get("/workspaces/{workspace_id}/notification-escalation-policies")
async def list_escalation_policies(
    workspace_id: WorkspaceId, _context: ReadContext, session: Session
) -> dict[str, object]:
    rows = (
        await session.scalars(
            select(NotificationEscalationPolicy)
            .where(NotificationEscalationPolicy.workspace_id == workspace_id)
            .order_by(NotificationEscalationPolicy.name)
        )
    ).all()
    return {"data": [_item(row) for row in rows]}


@router.post("/workspaces/{workspace_id}/notification-escalation-policies", status_code=201)
async def create_escalation_policy(
    workspace_id: WorkspaceId,
    payload: EscalationPolicyInput,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    await _validate_targets(session, workspace_id, payload.levels)
    row = NotificationEscalationPolicy(
        workspace_id=workspace_id,
        created_by=context.membership.user_id if context.membership else None,
        name=payload.name,
        enabled=payload.enabled,
        levels=[level.model_dump(mode="json") for level in payload.levels],
        repeat_interval_seconds=payload.repeat_interval_seconds,
        timezone=payload.timezone,
        quiet_hours_start=payload.quiet_hours_start,
        quiet_hours_end=payload.quiet_hours_end,
    )
    session.add(row)
    try:
        await session.flush()
        _audit(session, context, row.id, "notification.escalation_policy_created")
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409, detail="Escalation policy name already exists"
        ) from exc
    await session.refresh(row)
    return {"data": _item(row)}


@router.put("/workspaces/{workspace_id}/notification-escalation-policies/{policy_id}")
async def update_escalation_policy(
    workspace_id: WorkspaceId,
    policy_id: UUID,
    payload: EscalationPolicyInput,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    row = await _policy(session, workspace_id, policy_id)
    await _validate_targets(session, workspace_id, payload.levels)
    row.name = payload.name
    row.enabled = payload.enabled
    row.levels = [level.model_dump(mode="json") for level in payload.levels]
    row.repeat_interval_seconds = payload.repeat_interval_seconds
    row.timezone = payload.timezone
    row.quiet_hours_start = payload.quiet_hours_start
    row.quiet_hours_end = payload.quiet_hours_end
    _audit(session, context, row.id, "notification.escalation_policy_updated")
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409, detail="Escalation policy name already exists"
        ) from exc
    await session.refresh(row)
    return {"data": _item(row)}
