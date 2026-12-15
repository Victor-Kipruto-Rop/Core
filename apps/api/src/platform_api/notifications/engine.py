"""Turn registered outbox events into safe, persistent inbox records."""

from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from urllib.parse import quote
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.audit import OutboxEvent
from ..models.core import User, Workspace, WorkspaceMembership
from ..models.notification import (
    Notification,
    NotificationChannel,
    NotificationDelivery,
    NotificationPreference,
)


@dataclass(frozen=True)
class NotificationTemplate:
    category: str
    severity: str
    priority: int
    title: str
    body: str
    resource: str
    mandatory: bool = False


EVENT_REGISTRY: dict[str, NotificationTemplate] = {
    "workspace.created": NotificationTemplate(
        category="workspace",
        severity="informational",
        priority=3,
        title="Workspace created",
        body="Your workspace is ready.",
        resource="overview",
    ),
    "pipeline.version_created": NotificationTemplate(
        category="pipeline",
        severity="informational",
        priority=3,
        title="Pipeline version created",
        body="A new pipeline version is available in this workspace.",
        resource="pipelines",
    ),
    "workspace.member_added": NotificationTemplate(
        category="workspace",
        severity="informational",
        priority=3,
        title="Workspace member added",
        body="A member was added to this workspace.",
        resource="settings/members",
    ),
    "workspace.member_removed": NotificationTemplate(
        category="security",
        severity="warning",
        priority=2,
        title="Workspace access changed",
        body="A member's access to this workspace was removed.",
        resource="settings/members",
        mandatory=True,
    ),
    "workspace.invitation_accepted": NotificationTemplate(
        category="workspace",
        severity="informational",
        priority=3,
        title="Workspace invitation accepted",
        body="A workspace invitation was accepted.",
        resource="settings/members",
    ),
    "pipeline.run_succeeded": NotificationTemplate(
        category="pipeline",
        severity="informational",
        priority=3,
        title="Pipeline run completed",
        body="A pipeline run completed successfully.",
        resource="pipelines",
    ),
    "pipeline.run_failed": NotificationTemplate(
        category="pipeline",
        severity="error",
        priority=2,
        title="Pipeline run failed",
        body="A pipeline run failed. Review its run details.",
        resource="pipelines",
    ),
    "pipeline.run_cancelled": NotificationTemplate(
        category="pipeline",
        severity="warning",
        priority=2,
        title="Pipeline run cancelled",
        body="A pipeline run was cancelled.",
        resource="pipelines",
    ),
    "pipeline.schedule_failed": NotificationTemplate(
        category="pipeline",
        severity="error",
        priority=2,
        title="Pipeline schedule failed",
        body="A scheduled pipeline run could not be started.",
        resource="pipelines",
    ),
    "data_source.connection_failed": NotificationTemplate(
        category="data_source",
        severity="error",
        priority=2,
        title="Data source connection failed",
        body="A data source connection check failed.",
        resource="data-sources",
    ),
    "ingestion.completed": NotificationTemplate(
        category="ingestion",
        severity="informational",
        priority=3,
        title="Ingestion completed",
        body="A data ingestion run completed.",
        resource="data-sources",
    ),
    "ingestion.failed": NotificationTemplate(
        category="ingestion",
        severity="error",
        priority=2,
        title="Ingestion failed",
        body="A data ingestion run failed.",
        resource="data-sources",
    ),
    "processing.completed": NotificationTemplate(
        category="processing",
        severity="informational",
        priority=3,
        title="Processing completed",
        body="A processing run completed.",
        resource="processing",
    ),
    "processing.failed": NotificationTemplate(
        category="processing",
        severity="error",
        priority=2,
        title="Processing failed",
        body="A processing run failed.",
        resource="processing",
    ),
    "quality.degraded": NotificationTemplate(
        category="quality",
        severity="warning",
        priority=2,
        title="Data quality degraded",
        body="A data quality check detected a degradation.",
        resource="data-catalog",
    ),
    "catalog.schema_drift": NotificationTemplate(
        category="catalog",
        severity="warning",
        priority=2,
        title="Schema drift detected",
        body="A dataset schema changed since its last profile.",
        resource="data-catalog",
    ),
    "catalog.profile_completed": NotificationTemplate(
        category="catalog",
        severity="informational",
        priority=3,
        title="Dataset profile updated",
        body="A dataset profile is available in the catalog.",
        resource="data-catalog",
    ),
    "catalog.freshness_violation": NotificationTemplate(
        category="catalog",
        severity="warning",
        priority=2,
        title="Dataset freshness threshold exceeded",
        body="A dataset has not been updated within its expected interval.",
        resource="data-catalog",
    ),
    "storage.capacity_warning": NotificationTemplate(
        category="storage",
        severity="warning",
        priority=2,
        title="Storage capacity warning",
        body="Workspace storage is approaching its configured limit.",
        resource="storage",
    ),
    "storage.operation_failed": NotificationTemplate(
        category="storage",
        severity="error",
        priority=2,
        title="Storage operation failed",
        body="A storage operation failed.",
        resource="storage",
    ),
    "alert.firing": NotificationTemplate(
        category="monitoring",
        severity="critical",
        priority=1,
        title="Operational alert firing",
        body="An operational alert requires attention.",
        resource="monitoring/alerts",
        mandatory=True,
    ),
    "alert.resolved": NotificationTemplate(
        category="monitoring",
        severity="informational",
        priority=3,
        title="Operational alert resolved",
        body="An operational alert has recovered.",
        resource="monitoring/alerts",
    ),
}


def enqueue_notification_event(
    session: AsyncSession,
    *,
    workspace_id: UUID,
    event_type: str,
    aggregate_type: str,
    aggregate_id: UUID,
) -> OutboxEvent:
    """Queue a registered event in the caller's transaction without record data."""
    if event_type not in EVENT_REGISTRY:
        raise ValueError("Notification event is not registered")
    event = OutboxEvent(
        workspace_id=workspace_id,
        event_type=event_type,
        aggregate_type=aggregate_type,
        aggregate_id=aggregate_id,
        payload={},
        status="pending",
        attempt_count=0,
        available_at=datetime.now(UTC),
    )
    session.add(event)
    return event


async def materialize_outbox_notification(session: AsyncSession, event: OutboxEvent) -> int:
    """Create one inbox row per active workspace member, once per outbox event."""
    template = EVENT_REGISTRY.get(event.event_type)
    if template is None:
        return 0
    workspace = await session.get(Workspace, event.workspace_id)
    if workspace is None or workspace.deleted_at is not None:
        return 0
    recipient_ids = (
        await session.scalars(
            select(WorkspaceMembership.user_id)
            .join(User, User.id == WorkspaceMembership.user_id)
            .where(
                WorkspaceMembership.workspace_id == event.workspace_id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
                User.status == "active",
                User.disabled_at.is_(None),
            )
        )
    ).all()
    if not recipient_ids:
        return 0
    preferences = (
        await session.scalars(
            select(NotificationPreference).where(
                NotificationPreference.workspace_id == event.workspace_id,
                NotificationPreference.user_id.in_(recipient_ids),
                NotificationPreference.event_type.in_((event.event_type, "*")),
            )
        )
    ).all()
    channels = (
        await session.scalars(
            select(NotificationChannel).where(
                NotificationChannel.workspace_id == event.workspace_id,
                NotificationChannel.enabled.is_(True),
            )
        )
    ).all()
    preferences_by_recipient: dict[UUID, list[NotificationPreference]] = {}
    for preference in preferences:
        preferences_by_recipient.setdefault(preference.user_id, []).append(preference)
    channels_by_type: dict[str, list[NotificationChannel]] = {}
    for channel in channels:
        channels_by_type.setdefault(channel.channel_type, []).append(channel)
    resource_path = f"/w/{quote(workspace.slug, safe='')}/{template.resource}"
    created = 0
    for user_id in recipient_ids:
        existing = await session.scalar(
            select(Notification.id).where(
                Notification.outbox_event_id == event.id,
                Notification.user_id == user_id,
            )
        )
        if existing is not None:
            continue
        notification = Notification(
            workspace_id=event.workspace_id,
            user_id=user_id,
            outbox_event_id=event.id,
            event_type=event.event_type,
            category=template.category,
            severity=template.severity,
            priority=template.priority,
            title=template.title,
            body=template.body,
            resource_path=resource_path,
        )
        session.add(notification)
        await session.flush()
        recipient_preferences = preferences_by_recipient.get(user_id, [])
        for channel_type, recipient_channels in channels_by_type.items():
            preference = _effective_preference(
                recipient_preferences,
                event.event_type,
                channel_type,
            )
            now = datetime.now(UTC)
            if template.mandatory:
                frequency = "immediate"
                available_at = now
            else:
                if preference is None or preference.frequency == "disabled":
                    continue
                frequency = preference.frequency
                available_at = _next_delivery_at(now, preference)
            for channel in recipient_channels:
                session.add(
                    NotificationDelivery(
                        workspace_id=event.workspace_id,
                        notification_id=notification.id,
                        channel_id=channel.id,
                        user_id=user_id,
                        channel_type=channel_type,
                        status="pending",
                        frequency=frequency,
                        attempt_count=0,
                        available_at=available_at,
                    )
                )
        created += 1
    return created


def _effective_preference(
    preferences: list[NotificationPreference],
    event_type: str,
    channel_type: str,
) -> NotificationPreference | None:
    matching = [
        preference
        for preference in preferences
        if preference.channel_type == channel_type and preference.event_type in {event_type, "*"}
    ]
    return next(
        (preference for preference in matching if preference.event_type == event_type),
        next((preference for preference in matching if preference.event_type == "*"), None),
    )


def _next_delivery_at(
    now: datetime,
    preference: NotificationPreference,
) -> datetime:
    try:
        zone = ZoneInfo(preference.timezone)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError("Notification preference has an invalid timezone.") from exc

    local_now = now.astimezone(zone)
    if preference.frequency == "daily":
        target = datetime.combine(local_now.date(), time(hour=9), tzinfo=zone)
        if target <= local_now:
            target += timedelta(days=1)
    elif preference.frequency == "weekly":
        days_until_monday = (-local_now.weekday()) % 7
        target = datetime.combine(
            local_now.date() + timedelta(days=days_until_monday),
            time(hour=9),
            tzinfo=zone,
        )
        if target <= local_now:
            target += timedelta(days=7)
    else:
        target = local_now

    start = preference.quiet_hours_start
    end = preference.quiet_hours_end
    if start is None or end is None:
        return target.astimezone(UTC)

    local_time = target.timetz().replace(tzinfo=None)
    in_quiet_period = (
        start <= local_time < end if start < end else local_time >= start or local_time < end
    )
    if in_quiet_period:
        end_date = target.date()
        if start > end and local_time >= start:
            end_date += timedelta(days=1)
        target = datetime.combine(end_date, end, tzinfo=zone)
    return target.astimezone(UTC)
