"""Workspace notification channels, preferences, and delivery history."""

import asyncio
import re
from datetime import UTC, datetime, time
from typing import Annotated, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.credential_crypto import CredentialCryptoError, encrypt_credential_value
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.core import User
from ....models.notification import (
    NotificationChannel,
    NotificationDelivery,
    NotificationPreference,
)
from ....notifications.delivery import (
    NotificationDeliveryError,
    encode_channel_secret,
    send_test_channel_notification,
    validated_webhook_url,
)
from ....notifications.engine import EVENT_REGISTRY
from ....notifications.worker import retry_dead_letter_delivery

router = APIRouter(tags=["notification management"])
WorkspaceId = Annotated[UUID, Path()]
Session = Annotated[AsyncSession, Depends(get_db_session)]
ReadContext = Annotated[
    WorkspaceContext,
    Depends(require_workspace_permission("workspace.read")),
]
ManageContext = Annotated[
    WorkspaceContext,
    Depends(require_workspace_permission("notifications.manage")),
]
ChannelType = Literal["email", "slack", "webhook"]
Frequency = Literal["immediate", "daily", "weekly", "disabled"]
_EVENT_TYPE_PATTERN = re.compile(r"^[a-z][a-z0-9_.-]{1,99}$")


class ChannelCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    channel_type: ChannelType
    url: str | None = Field(default=None, max_length=2048)
    signing_secret: str | None = Field(default=None, min_length=16, max_length=512)


class ChannelUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    enabled: bool | None = None


class PreferenceUpdate(BaseModel):
    event_type: str = Field(default="*", max_length=100)
    channel_type: Literal["in_app", "email", "slack", "webhook"]
    frequency: Frequency
    timezone: str = Field(default="UTC", max_length=64)
    quiet_hours_start: time | None = None
    quiet_hours_end: time | None = None

    @model_validator(mode="after")
    def validate_preference(self) -> "PreferenceUpdate":
        if self.event_type != "*" and not _EVENT_TYPE_PATTERN.fullmatch(self.event_type):
            raise ValueError("Event type has an invalid format.")
        if (self.quiet_hours_start is None) != (self.quiet_hours_end is None):
            raise ValueError("Both quiet-hours boundaries must be set together.")
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Timezone must be a valid IANA timezone.") from exc
        template = EVENT_REGISTRY.get(self.event_type)
        if template is not None and template.mandatory and self.frequency == "disabled":
            raise ValueError("Mandatory security notifications cannot be disabled.")
        return self


def _channel_item(channel: NotificationChannel) -> dict[str, object]:
    return {
        "id": str(channel.id),
        "name": channel.name,
        "channel_type": channel.channel_type,
        "enabled": channel.enabled,
        "availability": channel.availability,
        "last_tested_at": channel.last_tested_at.isoformat() if channel.last_tested_at else None,
        "last_error": channel.last_error,
        "created_at": channel.created_at.isoformat(),
    }


def _preference_item(preference: NotificationPreference) -> dict[str, object]:
    return {
        "id": str(preference.id),
        "event_type": preference.event_type,
        "channel_type": preference.channel_type,
        "frequency": preference.frequency,
        "timezone": preference.timezone,
        "quiet_hours_start": preference.quiet_hours_start.isoformat()
        if preference.quiet_hours_start
        else None,
        "quiet_hours_end": preference.quiet_hours_end.isoformat()
        if preference.quiet_hours_end
        else None,
    }


def _current_user_id(context: WorkspaceContext) -> UUID:
    if context.membership is None or context.principal.principal_type != "user":
        raise HTTPException(status_code=403, detail="User membership required")
    return context.membership.user_id


async def _write_audit(
    session: AsyncSession,
    context: WorkspaceContext,
    action: str,
    resource_id: UUID,
    summary: str,
) -> None:
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=_current_user_id(context),
            actor_type=context.principal.principal_type,
            action=action,
            resource_type="notification_channel",
            resource_id=resource_id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary=summary,
            metadata_={},
            created_at=datetime.now(UTC),
        )
    )


@router.get("/workspaces/{workspace_id}/notification-channels")
async def list_channels(
    workspace_id: WorkspaceId,
    _context: ReadContext,
    session: Session,
) -> dict[str, object]:
    channels = (
        await session.scalars(
            select(NotificationChannel)
            .where(NotificationChannel.workspace_id == workspace_id)
            .order_by(NotificationChannel.created_at.desc())
        )
    ).all()
    return {"data": [_channel_item(channel) for channel in channels]}


@router.post("/workspaces/{workspace_id}/notification-channels", status_code=201)
async def create_channel(
    workspace_id: WorkspaceId,
    payload: ChannelCreate,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    if context.principal.principal_type != "user":
        raise HTTPException(status_code=403, detail="User principal required")
    secret_values: dict[str, str] = {}
    configuration: dict[str, object] = {}
    if payload.channel_type == "slack":
        if not payload.url or payload.signing_secret:
            raise HTTPException(
                status_code=422,
                detail="Slack requires its HTTPS webhook URL only.",
            )
        try:
            await asyncio.to_thread(validated_webhook_url, payload.url, slack=True)
        except NotificationDeliveryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        secret_values["url"] = payload.url
    elif payload.channel_type == "webhook":
        if not payload.url or not payload.signing_secret:
            raise HTTPException(
                status_code=422,
                detail="Webhooks require an allowlisted HTTPS URL and signing secret.",
            )
        try:
            await asyncio.to_thread(validated_webhook_url, payload.url)
        except NotificationDeliveryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        secret_values["url"] = payload.url
        secret_values["signing_secret"] = payload.signing_secret
    elif payload.url is not None or payload.signing_secret is not None:
        raise HTTPException(
            status_code=422,
            detail="Email channels do not accept endpoint secrets.",
        )

    channel_id = uuid4()
    encrypted_secret = None
    secret_key_version = None
    if secret_values:
        try:
            encrypted_secret, secret_key_version = await encrypt_credential_value(
                encode_channel_secret(secret_values),
                workspace_id,
                channel_id,
            )
        except CredentialCryptoError as exc:
            raise HTTPException(
                status_code=503,
                detail="Notification channel encryption is unavailable.",
            ) from exc
    channel = NotificationChannel(
        id=channel_id,
        workspace_id=workspace_id,
        created_by=_current_user_id(context),
        name=payload.name.strip(),
        channel_type=payload.channel_type,
        enabled=True,
        configuration=configuration,
        encrypted_secret=encrypted_secret,
        secret_key_version=secret_key_version,
        availability="unknown",
    )
    session.add(channel)
    await session.flush()
    await _write_audit(
        session,
        context,
        "notification.channel.created",
        channel.id,
        f"Created {channel.channel_type} notification channel",
    )
    await session.commit()
    await session.refresh(channel)
    return {"data": _channel_item(channel)}


@router.patch("/workspaces/{workspace_id}/notification-channels/{channel_id}")
async def update_channel(
    workspace_id: WorkspaceId,
    channel_id: UUID,
    payload: ChannelUpdate,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    channel = await session.scalar(
        select(NotificationChannel).where(
            NotificationChannel.workspace_id == workspace_id,
            NotificationChannel.id == channel_id,
        )
    )
    if channel is None:
        raise HTTPException(status_code=404, detail="Notification channel not found")
    if payload.name is not None:
        channel.name = payload.name.strip()
    if payload.enabled is not None:
        channel.enabled = payload.enabled
    await _write_audit(
        session,
        context,
        "notification.channel.updated",
        channel.id,
        "Updated notification channel settings",
    )
    await session.commit()
    await session.refresh(channel)
    return {"data": _channel_item(channel)}


@router.delete("/workspaces/{workspace_id}/notification-channels/{channel_id}")
async def disable_channel(
    workspace_id: WorkspaceId,
    channel_id: UUID,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    channel = await session.scalar(
        select(NotificationChannel).where(
            NotificationChannel.workspace_id == workspace_id,
            NotificationChannel.id == channel_id,
        )
    )
    if channel is None:
        raise HTTPException(status_code=404, detail="Notification channel not found")
    channel.enabled = False
    channel.encrypted_secret = None
    channel.secret_key_version = None
    await _write_audit(
        session,
        context,
        "notification.channel.disabled",
        channel.id,
        "Disabled notification channel and erased its credential",
    )
    await session.commit()
    return {"data": {"id": str(channel.id), "enabled": False}}


@router.post("/workspaces/{workspace_id}/notification-channels/{channel_id}/test")
async def test_channel(
    workspace_id: WorkspaceId,
    channel_id: UUID,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    channel = await session.scalar(
        select(NotificationChannel).where(
            NotificationChannel.workspace_id == workspace_id,
            NotificationChannel.id == channel_id,
            NotificationChannel.enabled.is_(True),
        )
    )
    if channel is None:
        raise HTTPException(status_code=404, detail="Enabled notification channel not found")
    user = await session.get(User, _current_user_id(context))
    if user is None:
        raise HTTPException(status_code=403, detail="Application user is unavailable")
    tested_at = datetime.now(UTC)
    channel.last_tested_at = tested_at
    try:
        receipt = await send_test_channel_notification(channel, user)
    except NotificationDeliveryError as exc:
        channel.availability = "unavailable"
        channel.last_error = str(exc)[:200]
        await session.commit()
        raise HTTPException(
            status_code=503,
            detail="Notification channel test was not accepted.",
        ) from exc
    channel.availability = "available"
    channel.last_error = None
    await session.commit()
    return {
        "data": {
            "accepted": receipt.accepted,
            "meaning": "provider_accepted_not_confirmed_delivered",
            "tested_at": tested_at.isoformat(),
        }
    }


@router.get("/workspaces/{workspace_id}/notification-preferences")
async def get_preferences(
    workspace_id: WorkspaceId,
    context: ReadContext,
    session: Session,
) -> dict[str, object]:
    user_id = _current_user_id(context)
    preferences = (
        await session.scalars(
            select(NotificationPreference)
            .where(
                NotificationPreference.workspace_id == workspace_id,
                NotificationPreference.user_id == user_id,
            )
            .order_by(NotificationPreference.event_type, NotificationPreference.channel_type)
        )
    ).all()
    return {"data": [_preference_item(preference) for preference in preferences]}


@router.put("/workspaces/{workspace_id}/notification-preferences")
async def save_preference(
    workspace_id: WorkspaceId,
    payload: PreferenceUpdate,
    context: ReadContext,
    session: Session,
) -> dict[str, object]:
    user_id = _current_user_id(context)
    preference = await session.scalar(
        select(NotificationPreference).where(
            NotificationPreference.workspace_id == workspace_id,
            NotificationPreference.user_id == user_id,
            NotificationPreference.event_type == payload.event_type,
            NotificationPreference.channel_type == payload.channel_type,
        )
    )
    values = payload.model_dump()
    if preference is None:
        preference = NotificationPreference(
            workspace_id=workspace_id,
            user_id=user_id,
            **values,
        )
        session.add(preference)
    else:
        for key, value in values.items():
            setattr(preference, key, value)
    await session.commit()
    await session.refresh(preference)
    return {"data": _preference_item(preference)}


@router.delete("/workspaces/{workspace_id}/notification-preferences")
async def remove_preference(
    workspace_id: WorkspaceId,
    event_type: Annotated[str, Query(min_length=1, max_length=100)],
    channel_type: Annotated[str, Query(min_length=1, max_length=16)],
    context: ReadContext,
    session: Session,
) -> dict[str, object]:
    user_id = _current_user_id(context)
    preference = await session.scalar(
        select(NotificationPreference).where(
            NotificationPreference.workspace_id == workspace_id,
            NotificationPreference.user_id == user_id,
            NotificationPreference.event_type == event_type,
            NotificationPreference.channel_type == channel_type,
        )
    )
    if preference is None:
        return {"data": {"deleted": False}}
    await session.delete(preference)
    await session.commit()
    return {"data": {"deleted": True}}


@router.get("/workspaces/{workspace_id}/notification-deliveries")
async def list_deliveries(
    workspace_id: WorkspaceId,
    _context: ManageContext,
    session: Session,
    status: Annotated[
        Literal["pending", "processing", "accepted", "failed", "dead_letter", "skipped"] | None,
        Query(),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    filters = [NotificationDelivery.workspace_id == workspace_id]
    if status:
        filters.append(NotificationDelivery.status == status)
    total = await session.scalar(select(func.count(NotificationDelivery.id)).where(*filters))
    deliveries = (
        await session.scalars(
            select(NotificationDelivery)
            .where(*filters)
            .order_by(NotificationDelivery.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return {
        "data": {
            "items": [
                {
                    "id": str(item.id),
                    "notification_id": str(item.notification_id),
                    "channel_id": str(item.channel_id),
                    "channel_type": item.channel_type,
                    "status": item.status,
                    "attempt_count": item.attempt_count,
                    "available_at": item.available_at.isoformat(),
                    "accepted_at": item.accepted_at.isoformat() if item.accepted_at else None,
                    "provider_message_id": item.provider_message_id,
                    "last_error": item.last_error,
                    "created_at": item.created_at.isoformat(),
                }
                for item in deliveries
            ],
            "total": total or 0,
            "limit": limit,
            "offset": offset,
        }
    }


@router.post("/workspaces/{workspace_id}/notification-deliveries/{delivery_id}/retry")
async def retry_delivery(
    workspace_id: WorkspaceId,
    delivery_id: UUID,
    _context: ManageContext,
    _session: Session,
) -> dict[str, object]:
    retried = await retry_dead_letter_delivery(delivery_id, workspace_id=workspace_id)
    if not retried:
        raise HTTPException(status_code=404, detail="Dead-letter delivery not found")
    return {"data": {"id": str(delivery_id), "status": "pending"}}
