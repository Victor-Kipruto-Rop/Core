from __future__ import annotations

import asyncio
import logging
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

from kombu.exceptions import OperationalError
from platform_shared import get_settings
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.engine import SessionFactory
from ..models.audit import AuditLog, OutboxEvent
from ..models.pipeline import (
    Pipeline,
    PipelineEventSubscription,
    PipelineRun,
    PipelineVersion,
)
from ..notifications.engine import materialize_outbox_notification

logger = logging.getLogger(__name__)


async def publish_pending_events(limit: int = 100) -> dict[str, int]:
    published = 0
    triggered = 0
    failed = 0
    prepared: list[tuple[UUID, list[UUID], bool]] = []
    async with SessionFactory() as session:
        events = (
            await session.scalars(
                select(OutboxEvent)
                .where(
                    OutboxEvent.status.in_(("pending", "retry")),
                    OutboxEvent.available_at <= datetime.now(UTC),
                )
                .order_by(OutboxEvent.created_at)
                .limit(limit)
                .with_for_update(skip_locked=True)
            )
        ).all()
        for event in events:
            notification_failed = False
            try:
                async with session.begin_nested():
                    await materialize_outbox_notification(session, event)
            except SQLAlchemyError as exc:
                notification_failed = True
                logger.warning(
                    "Notification materialization failed; pipeline dispatch will continue",
                    extra={"event_id": str(event.id), "error_type": type(exc).__name__},
                )
            subscriptions_statement = select(PipelineEventSubscription).where(
                PipelineEventSubscription.workspace_id == event.workspace_id,
                PipelineEventSubscription.event_type == event.event_type,
                PipelineEventSubscription.enabled.is_(True),
            )
            if event.aggregate_type == "data_source":
                subscriptions_statement = subscriptions_statement.where(
                    (PipelineEventSubscription.source_id.is_(None))
                    | (PipelineEventSubscription.source_id == event.aggregate_id)
                )
            else:
                subscriptions_statement = subscriptions_statement.where(
                    PipelineEventSubscription.source_id.is_(None)
                )
            subscriptions = (await session.scalars(subscriptions_statement)).all()
            run_ids: list[UUID] = []
            for subscription in subscriptions:
                if _matches_filter(
                    event.payload,
                    subscription.filter_,
                ):
                    run_id = await _queue_subscription_run(session, event, subscription)
                    if run_id is not None:
                        run_ids.append(run_id)
            event.attempt_count += 1
            event.status = "retry"
            event.available_at = datetime.now(UTC) + _retry_delay(event.attempt_count)
            prepared.append((event.id, run_ids, notification_failed))
        await session.commit()

    for event_id, run_ids, notification_failed in prepared:
        dispatch_failed = False
        for run_id in run_ids:
            try:
                from ..tasks.orchestration import execute_pipeline_run_task

                await asyncio.to_thread(
                    execute_pipeline_run_task.apply_async,  # pyright: ignore[reportFunctionMemberAccess]
                    args=[str(run_id)],
                    task_id=str(run_id),
                )
            except OperationalError as exc:
                dispatch_failed = True
                logger.warning(
                    "Outbox pipeline dispatch failed; event will be retried",
                    extra={
                        "event_id": str(event_id),
                        "pipeline_run_id": str(run_id),
                        "error_type": type(exc).__name__,
                    },
                )
            else:
                triggered += 1

        async with SessionFactory() as session:
            event = await session.get(OutboxEvent, event_id)
            if event is None:
                raise RuntimeError("Outbox event disappeared during publication.")
            if dispatch_failed or notification_failed:
                event.status = "retry"
                event.available_at = datetime.now(UTC) + _retry_delay(event.attempt_count)
                failed += 1
            else:
                event.status = "published"
                event.published_at = datetime.now(UTC)
                published += 1
            await session.commit()
    return {"published": published, "triggered": triggered, "failed": failed}


def _matches_filter(payload: dict[str, object], filter_value: dict[str, object]) -> bool:
    if not filter_value:
        return True
    for key, expected in filter_value.items():
        current: object = payload
        for segment in key.split("."):
            if not isinstance(current, Mapping):
                return False
            mapping = cast(Mapping[str, object], current)
            if segment not in mapping:
                return False
            current = mapping[segment]
        if current != expected:
            return False
    return True


async def _queue_subscription_run(
    session: AsyncSession,
    event: OutboxEvent,
    subscription: PipelineEventSubscription,
) -> UUID | None:
    pipeline = await session.scalar(
        select(Pipeline).where(
            Pipeline.id == subscription.pipeline_id,
            Pipeline.workspace_id == subscription.workspace_id,
            Pipeline.deleted_at.is_(None),
            Pipeline.status == "published",
        )
    )
    if pipeline is None or pipeline.published_version_id is None:
        return None
    version = await session.scalar(
        select(PipelineVersion).where(
            PipelineVersion.id == pipeline.published_version_id,
            PipelineVersion.pipeline_id == pipeline.id,
            PipelineVersion.workspace_id == pipeline.workspace_id,
            PipelineVersion.published_at.is_not(None),
        )
    )
    if version is None:
        return None
    idempotency_key = f"event:{event.id}:{pipeline.id}"
    existing = await session.scalar(
        select(PipelineRun)
        .where(
            PipelineRun.workspace_id == subscription.workspace_id,
            PipelineRun.idempotency_key == idempotency_key,
        )
        .with_for_update()
    )
    if existing is not None:
        return existing.id if existing.status == "queued" else None
    settings = get_settings()
    run = PipelineRun(
        workspace_id=subscription.workspace_id,
        pipeline_id=pipeline.id,
        pipeline_version_id=version.id,
        trigger_type="event",
        trigger_identifier=event.event_type,
        correlation_id=event.payload.get("correlation_id")
        if isinstance(event.payload.get("correlation_id"), str)
        else None,
        execution_parameters={"event": event.payload},
        status="queued",
        idempotency_key=idempotency_key,
        timeout_seconds=settings.orchestration_task_timeout_seconds,
        max_attempts=settings.orchestration_max_attempts,
        metadata_={"event_id": str(event.id)},
    )
    session.add(run)
    await session.flush()
    session.add(
        AuditLog(
            workspace_id=subscription.workspace_id,
            actor_type="system",
            action="pipeline.run_submitted",
            resource_type="pipeline_run",
            resource_id=run.id,
            outcome="success",
            request_id=run.correlation_id,
            change_summary="Event-subscription pipeline execution submitted",
            metadata={"event_id": str(event.id), "event_type": event.event_type},
            created_at=datetime.now(UTC),
        )
    )
    return run.id


def _retry_delay(attempt_count: int) -> timedelta:
    base_seconds = get_settings().orchestration_retry_backoff_seconds
    multiplier = 2 ** min(max(attempt_count - 1, 0), 16)
    return timedelta(seconds=min(3600, base_seconds * multiplier))


async def enqueue_webhook_event(
    session: AsyncSession,
    *,
    workspace_id: UUID,
    source_id: UUID,
    payload: dict[str, object],
) -> OutboxEvent:
    event = OutboxEvent(
        workspace_id=workspace_id,
        event_type="data.webhook.received",
        aggregate_type="data_source",
        aggregate_id=source_id,
        payload={"source_id": str(source_id), "data": payload},
        status="pending",
        attempt_count=0,
        available_at=datetime.now(UTC),
    )
    session.add(event)
    await session.flush()
    return event
