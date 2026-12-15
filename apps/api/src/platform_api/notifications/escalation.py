"""Escalate firing workspace alerts to validated policy targets."""

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from typing import cast
from urllib.parse import quote
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select

from ..database.engine import SessionFactory
from ..models.core import User, Workspace, WorkspaceMembership
from ..models.notification import (
    Notification,
    NotificationAlert,
    NotificationAlertRule,
    NotificationChannel,
    NotificationDelivery,
    NotificationEscalationPolicy,
)

logger = logging.getLogger("platform_api.notifications.escalation")


@dataclass(frozen=True)
class EscalationLevel:
    delay_seconds: int
    recipient_user_ids: tuple[UUID, ...]
    channel_ids: tuple[UUID, ...]


def _level(value: object) -> EscalationLevel | None:
    if not isinstance(value, dict):
        return None
    values = cast(Mapping[str, object], value)
    raw_delay = values.get("delay_seconds")
    raw_users = values.get("recipient_user_ids")
    raw_channels = values.get("channel_ids")
    if (
        not isinstance(raw_delay, int)
        or not 60 <= raw_delay <= 86400
        or not isinstance(raw_users, list)
        or not isinstance(raw_channels, list)
    ):
        return None
    user_values = cast(list[object], raw_users)
    channel_values = cast(list[object], raw_channels)
    try:
        users = tuple(UUID(item) for item in user_values if isinstance(item, str))
        channels = tuple(UUID(item) for item in channel_values if isinstance(item, str))
    except ValueError:
        return None
    if (
        not users
        or not channels
        or len(users) != len(user_values)
        or len(channels) != len(channel_values)
    ):
        return None
    return EscalationLevel(raw_delay, users, channels)


def _in_quiet_hours(now: datetime, timezone: str, start: time | None, end: time | None) -> bool:
    if start is None or end is None:
        return False
    local = now.astimezone(ZoneInfo(timezone)).time().replace(tzinfo=None)
    if start < end:
        return start <= local < end
    return local >= start or local < end


async def process_due_escalations(limit: int = 100) -> dict[str, int]:
    if not 1 <= limit <= 500:
        raise ValueError("Escalation batch limit must be between 1 and 500")
    now = datetime.now(UTC)
    escalated = 0
    async with SessionFactory() as session:
        rows = (
            await session.execute(
                select(NotificationAlert, NotificationAlertRule, NotificationEscalationPolicy)
                .join(NotificationAlertRule, NotificationAlert.rule_id == NotificationAlertRule.id)
                .join(
                    NotificationEscalationPolicy,
                    NotificationAlertRule.escalation_policy_id == NotificationEscalationPolicy.id,
                )
                .where(
                    NotificationAlert.status == "firing",
                    NotificationAlert.workspace_id == NotificationAlertRule.workspace_id,
                    NotificationEscalationPolicy.workspace_id == NotificationAlert.workspace_id,
                    NotificationAlertRule.enabled.is_(True),
                    NotificationEscalationPolicy.enabled.is_(True),
                    (NotificationAlert.silenced_until.is_(None))
                    | (NotificationAlert.silenced_until <= now),
                )
                .order_by(NotificationAlert.started_at)
                .limit(limit)
                .with_for_update(of=NotificationAlert, skip_locked=True)
            )
        ).all()
        for raw_alert, _rule, raw_policy in rows:
            alert = cast(NotificationAlert, raw_alert)
            policy = cast(NotificationEscalationPolicy, raw_policy)
            levels = [_level(value) for value in policy.levels]
            if not levels or any(level is None for level in levels):
                logger.warning("Invalid escalation policy", extra={"policy_id": str(policy.id)})
                continue
            valid_levels: list[EscalationLevel] = [level for level in levels if level is not None]
            index = min(alert.escalation_level, len(valid_levels) - 1)
            level = valid_levels[index]
            if alert.escalation_level < len(valid_levels):
                due_at = alert.started_at + timedelta(seconds=level.delay_seconds)
            else:
                due_at = (alert.escalated_at or alert.started_at) + timedelta(
                    seconds=policy.repeat_interval_seconds
                )
            if now < due_at or _in_quiet_hours(
                now, policy.timezone, policy.quiet_hours_start, policy.quiet_hours_end
            ):
                continue
            workspace = await session.get(Workspace, alert.workspace_id)
            if workspace is None or workspace.deleted_at is not None:
                continue
            members = (
                await session.scalars(
                    select(WorkspaceMembership.user_id)
                    .join(User, User.id == WorkspaceMembership.user_id)
                    .where(
                        WorkspaceMembership.workspace_id == alert.workspace_id,
                        WorkspaceMembership.user_id.in_(level.recipient_user_ids),
                        WorkspaceMembership.status == "active",
                        WorkspaceMembership.suspended_at.is_(None),
                        User.status == "active",
                        User.disabled_at.is_(None),
                    )
                )
            ).all()
            channels = (
                await session.scalars(
                    select(NotificationChannel).where(
                        NotificationChannel.workspace_id == alert.workspace_id,
                        NotificationChannel.id.in_(level.channel_ids),
                        NotificationChannel.enabled.is_(True),
                    )
                )
            ).all()
            if not members or not channels:
                continue
            for user_id in members:
                notification = Notification(
                    workspace_id=alert.workspace_id,
                    user_id=user_id,
                    event_type="alert.firing",
                    category="monitoring",
                    severity=alert.severity,
                    priority=1,
                    title="Operational alert escalation",
                    body="An operational alert needs attention in this workspace.",
                    resource_path=f"/w/{quote(workspace.slug, safe='')}/monitoring/alerts",
                )
                session.add(notification)
                await session.flush()
                for channel in channels:
                    session.add(
                        NotificationDelivery(
                            workspace_id=alert.workspace_id,
                            notification_id=notification.id,
                            channel_id=channel.id,
                            user_id=user_id,
                            channel_type=channel.channel_type,
                            status="pending",
                            frequency="immediate",
                            attempt_count=0,
                            available_at=now,
                        )
                    )
            alert.escalation_level = min(alert.escalation_level + 1, len(valid_levels))
            alert.escalated_at = now
            escalated += 1
        await session.commit()
    return {"escalated": escalated}
