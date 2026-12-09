"""Claim and deliver persistent notification channel jobs."""

import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from platform_shared import get_settings
from sqlalchemy import or_, select

from ..database.engine import SessionFactory
from ..models.core import User, WorkspaceMembership
from ..models.notification import Notification, NotificationChannel, NotificationDelivery
from .delivery import NotificationDeliveryError, send_channel_notification

logger = logging.getLogger("platform_api.notifications.worker")


def build_digest_notification(
    delivery: NotificationDelivery,
    notifications: list[Notification],
) -> Notification:
    frequency = delivery.frequency
    title = f"{frequency.capitalize()} notification digest"
    severity_rank = {
        "informational": 1,
        "warning": 2,
        "error": 3,
        "critical": 4,
    }
    severity = max(
        (item.severity for item in notifications),
        key=lambda value: severity_rank.get(value, 0),
        default="informational",
    )
    priority = min((item.priority for item in notifications), default=3)
    ordered = sorted(
        notifications,
        key=lambda item: (item.created_at, item.title),
    )
    lines = [f"- {item.title}: {item.body}" for item in ordered]
    body = "\n".join(lines)
    if len(body) > 1000:
        body = body[:997].rstrip() + "..."
    return Notification(
        id=delivery.notification_id,
        workspace_id=delivery.workspace_id,
        user_id=delivery.user_id,
        event_type=f"notification.digest.{frequency}",
        category="digest",
        severity=severity,
        priority=priority,
        title=title,
        body=body,
        resource_path=None,
        created_at=datetime.now(UTC),
    )


async def process_pending_deliveries(limit: int = 100) -> dict[str, int]:
    if not 1 <= limit <= 500:
        raise ValueError("Delivery batch limit must be between 1 and 500.")
    settings = get_settings()
    now = datetime.now(UTC)
    claimed: list[UUID] = []
    digest_groups: dict[tuple[UUID, UUID, UUID, str], list[UUID]] = {}
    dead_lettered = 0
    async with SessionFactory() as session:
        due = (
            await session.scalars(
                select(NotificationDelivery)
                .where(
                    or_(
                        (
                            NotificationDelivery.status.in_(("pending", "failed"))
                            & (NotificationDelivery.available_at <= now)
                        ),
                        (
                            (NotificationDelivery.status == "processing")
                            & (NotificationDelivery.locked_until <= now)
                        ),
                    )
                )
                .order_by(NotificationDelivery.available_at, NotificationDelivery.created_at)
                .limit(limit)
                .with_for_update(skip_locked=True)
            )
        ).all()
        for delivery in due:
            if delivery.attempt_count >= settings.notification_delivery_max_attempts:
                delivery.status = "dead_letter"
                delivery.locked_until = None
                dead_lettered += 1
                continue
            delivery.status = "processing"
            delivery.attempt_count += 1
            delivery.locked_until = now + timedelta(
                seconds=settings.notification_delivery_lock_seconds
            )
            claimed.append(delivery.id)
            if delivery.frequency in {"daily", "weekly"}:
                key = (
                    delivery.workspace_id,
                    delivery.user_id,
                    delivery.channel_id,
                    delivery.frequency,
                )
                digest_groups.setdefault(key, []).append(delivery.id)
        await session.commit()

    accepted = 0
    failed = 0
    processed_digest_groups: set[tuple[UUID, UUID, UUID, str]] = set()
    for delivery_id in claimed:
        async with SessionFactory() as session:
            delivery = await session.scalar(
                select(NotificationDelivery)
                .where(
                    NotificationDelivery.id == delivery_id,
                    NotificationDelivery.status == "processing",
                )
                .with_for_update()
            )
            if delivery is None:
                continue
            siblings: list[NotificationDelivery] = [delivery]
            if delivery.frequency in {"daily", "weekly"}:
                digest_key = (
                    delivery.workspace_id,
                    delivery.user_id,
                    delivery.channel_id,
                    delivery.frequency,
                )
                if digest_key in processed_digest_groups:
                    continue
                processed_digest_groups.add(digest_key)
                sibling_ids = digest_groups[digest_key]
                sibling_rows = (
                    await session.scalars(
                        select(NotificationDelivery)
                        .where(
                            NotificationDelivery.id.in_(sibling_ids),
                            NotificationDelivery.status == "processing",
                        )
                        .with_for_update()
                    )
                ).all()
                siblings = list(sibling_rows)
                if not siblings:
                    continue
                notifications = [
                    notification
                    for sibling in siblings
                    if (notification := await session.get(Notification, sibling.notification_id))
                    is not None
                ]
                if not notifications:
                    for sibling in siblings:
                        sibling.status = "dead_letter"
                        sibling.locked_until = None
                        sibling.last_error = "related_record_unavailable"
                    dead_lettered += len(siblings)
                    await session.commit()
                    continue
                notification = build_digest_notification(delivery, notifications)
            else:
                notification = await session.get(Notification, delivery.notification_id)
            channel = await session.get(NotificationChannel, delivery.channel_id)
            user = await session.get(User, delivery.user_id)
            if notification is None or channel is None or user is None:
                for delivery_item in siblings:
                    delivery_item.status = "dead_letter"
                    delivery_item.locked_until = None
                    delivery_item.last_error = "related_record_unavailable"
                dead_lettered += len(siblings)
                await session.commit()
                continue
            membership_id = None
            if channel.enabled and user.status == "active" and user.disabled_at is None:
                membership_id = await session.scalar(
                    select(WorkspaceMembership.id).where(
                        WorkspaceMembership.workspace_id == delivery.workspace_id,
                        WorkspaceMembership.user_id == delivery.user_id,
                        WorkspaceMembership.status == "active",
                        WorkspaceMembership.suspended_at.is_(None),
                    )
                )
            if not channel.enabled or membership_id is None:
                for delivery_item in siblings:
                    delivery_item.status = "skipped"
                    delivery_item.locked_until = None
                    delivery_item.last_error = (
                        "channel_disabled" if not channel.enabled else "recipient_not_active"
                    )
                await session.commit()
                continue
            try:
                receipt = await send_channel_notification(channel, notification, user)
            except NotificationDeliveryError as exc:
                failed += len(siblings)
                channel.availability = "unavailable"
                channel.last_tested_at = datetime.now(UTC)
                channel.last_error = str(exc)[:200]
                for delivery_item in siblings:
                    delivery_item.last_error = str(exc)[:200]
                    delivery_item.locked_until = None
                    if delivery_item.attempt_count >= settings.notification_delivery_max_attempts:
                        delivery_item.status = "dead_letter"
                        dead_lettered += 1
                    else:
                        delivery_item.status = "failed"
                        delay_seconds = min(
                            3600,
                            5 * (2 ** min(delivery_item.attempt_count - 1, 10)),
                        )
                        delivery_item.available_at = datetime.now(UTC) + timedelta(
                            seconds=delay_seconds
                        )
                logger.warning(
                    "Notification delivery failed",
                    extra={
                        "delivery_id": str(delivery.id),
                        "channel_type": delivery.channel_type,
                        "error_type": type(exc).__name__,
                    },
                )
            else:
                if receipt.accepted:
                    accepted_at = datetime.now(UTC)
                    for delivery_item in siblings:
                        delivery_item.status = "accepted"
                        delivery_item.accepted_at = accepted_at
                        delivery_item.provider_message_id = receipt.provider_message_id
                        delivery_item.last_error = None
                        delivery_item.locked_until = None
                    channel.availability = "available"
                    channel.last_tested_at = accepted_at
                    channel.last_error = None
                    accepted += len(siblings)
                else:
                    failed += len(siblings)
                    channel.availability = "unavailable"
                    channel.last_tested_at = datetime.now(UTC)
                    channel.last_error = "provider_did_not_accept"
                    for delivery_item in siblings:
                        delivery_item.last_error = "provider_did_not_accept"
                        delivery_item.locked_until = None
                        if (
                            delivery_item.attempt_count
                            >= settings.notification_delivery_max_attempts
                        ):
                            delivery_item.status = "dead_letter"
                            dead_lettered += 1
                        else:
                            delivery_item.status = "failed"
                            delay_seconds = min(
                                3600,
                                5 * (2 ** min(delivery_item.attempt_count - 1, 10)),
                            )
                            delivery_item.available_at = datetime.now(UTC) + timedelta(
                                seconds=delay_seconds
                            )
            await session.commit()
    return {
        "claimed": len(claimed),
        "accepted": accepted,
        "failed": failed,
        "dead_lettered": dead_lettered,
    }


async def retry_dead_letter_delivery(
    delivery_id: UUID,
    *,
    workspace_id: UUID,
) -> bool:
    async with SessionFactory() as session:
        delivery = await session.scalar(
            select(NotificationDelivery)
            .where(
                NotificationDelivery.id == delivery_id,
                NotificationDelivery.workspace_id == workspace_id,
                NotificationDelivery.status == "dead_letter",
            )
            .with_for_update()
        )
        if delivery is None:
            return False
        delivery.status = "pending"
        delivery.attempt_count = 0
        delivery.available_at = datetime.now(UTC)
        delivery.locked_until = None
        delivery.last_error = None
        await session.commit()
    return True
