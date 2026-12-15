"""Evaluate allowlisted workspace metrics into durable alert state transitions."""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.engine import SessionFactory
from ..models.audit import OutboxEvent
from ..models.ingestion import IngestionRun
from ..models.notification import (
    NotificationAlert,
    NotificationAlertRule,
    NotificationAlertRuleEvaluation,
)
from ..models.pipeline import PipelineRun
from ..models.processing import ProcessingRun
from .engine import EVENT_REGISTRY, enqueue_notification_event

WORKSPACE_METRICS = {
    "pipeline.failed_1h": PipelineRun,
    "ingestion.failed_1h": IngestionRun,
    "processing.failed_1h": ProcessingRun,
}
logger = logging.getLogger("platform_api.notifications.alert_rules")


def valid_metric_key(key: str) -> bool:
    if key in WORKSPACE_METRICS:
        return True
    return (
        key.startswith("event:") and key[6:] in EVENT_REGISTRY and not key[6:].startswith("alert.")
    )


def threshold_met(value: float, operator: str, threshold: float) -> bool:
    if operator == "gt":
        return value > threshold
    if operator == "gte":
        return value >= threshold
    if operator == "lt":
        return value < threshold
    if operator == "lte":
        return value <= threshold
    if operator == "eq":
        return value == threshold
    raise ValueError("Unsupported alert comparison")


async def workspace_metric_value(
    session: AsyncSession, rule: NotificationAlertRule, now: datetime
) -> float:
    key = rule.metric_key
    if key is None or not valid_metric_key(key):
        raise ValueError("Alert rule uses an unsupported metric")
    since = now - timedelta(hours=1)
    if key.startswith("event:"):
        count = await session.scalar(
            select(func.count(OutboxEvent.id)).where(
                OutboxEvent.workspace_id == rule.workspace_id,
                OutboxEvent.event_type == key[6:],
                OutboxEvent.created_at >= since,
            )
        )
    else:
        model = WORKSPACE_METRICS[key]
        count = await session.scalar(
            select(func.count(model.id)).where(
                model.workspace_id == rule.workspace_id,
                model.status == "failed",
                model.completed_at >= since,
            )
        )
    return float(count or 0)


async def resolve_rule_alert(
    session: AsyncSession,
    rule: NotificationAlertRule,
    now: datetime,
    alert: NotificationAlert | None = None,
) -> None:
    """Close a workspace rule alert when its condition clears or the rule is disabled."""
    if alert is None:
        alert = await session.scalar(
            select(NotificationAlert)
            .where(
                NotificationAlert.workspace_id == rule.workspace_id,
                NotificationAlert.source == "workspace_metric",
                NotificationAlert.fingerprint == f"workspace_rule:{rule.id}",
            )
            .with_for_update()
        )
    if alert is None or alert.status == "resolved":
        return
    was_firing = alert.status in {"firing", "acknowledged"}
    alert.status = "resolved"
    alert.resolved_at = now
    alert.last_seen_at = now
    if was_firing:
        enqueue_notification_event(
            session,
            workspace_id=rule.workspace_id,
            event_type="alert.resolved",
            aggregate_type="notification_alert",
            aggregate_id=alert.id,
        )


async def evaluate_rule(
    session: AsyncSession, rule: NotificationAlertRule, now: datetime
) -> NotificationAlertRuleEvaluation:
    """Evaluate one rule while its row is locked by the caller."""
    value = await workspace_metric_value(session, rule, now)
    met = threshold_met(value, rule.operator, rule.threshold)
    evaluation = NotificationAlertRuleEvaluation(
        workspace_id=rule.workspace_id,
        rule_id=rule.id,
        status="ok",
        observed_value=value,
        condition_met=met,
        evaluated_at=now,
    )
    session.add(evaluation)
    fingerprint = f"workspace_rule:{rule.id}"
    alert = await session.scalar(
        select(NotificationAlert)
        .where(
            NotificationAlert.workspace_id == rule.workspace_id,
            NotificationAlert.source == "workspace_metric",
            NotificationAlert.fingerprint == fingerprint,
        )
        .with_for_update()
    )
    if not met:
        if alert is not None and alert.status != "resolved":
            await resolve_rule_alert(session, rule, now, alert)
        return evaluation
    if alert is None:
        alert = NotificationAlert(
            workspace_id=rule.workspace_id,
            rule_id=rule.id,
            source="workspace_metric",
            fingerprint=fingerprint,
            alert_name=rule.name,
            severity=rule.severity,
            status="pending" if rule.pending_seconds else "firing",
            summary=f"{rule.name} threshold reached",
            description=None,
            value=value,
            labels={},
            annotations={},
            started_at=now,
            last_seen_at=now,
            escalation_level=0,
        )
        session.add(alert)
        await session.flush()
        if alert.status == "firing":
            enqueue_notification_event(
                session,
                workspace_id=rule.workspace_id,
                event_type="alert.firing",
                aggregate_type="notification_alert",
                aggregate_id=alert.id,
            )
        return evaluation
    if alert.status == "resolved":
        alert.status = "pending" if rule.pending_seconds else "firing"
        alert.started_at = now
        alert.resolved_at = None
        alert.acknowledged_at = None
        alert.acknowledged_by = None
        alert.escalation_level = 0
        alert.escalated_at = None
        if alert.status == "firing":
            enqueue_notification_event(
                session,
                workspace_id=rule.workspace_id,
                event_type="alert.firing",
                aggregate_type="notification_alert",
                aggregate_id=alert.id,
            )
    elif alert.status == "pending" and now - alert.started_at >= timedelta(
        seconds=rule.pending_seconds
    ):
        alert.status = "firing"
        enqueue_notification_event(
            session,
            workspace_id=rule.workspace_id,
            event_type="alert.firing",
            aggregate_type="notification_alert",
            aggregate_id=alert.id,
        )
    alert.last_seen_at = now
    alert.value = value
    alert.severity = rule.severity
    return evaluation


async def process_due_alert_rules(limit: int = 100) -> dict[str, int]:
    if not 1 <= limit <= 500:
        raise ValueError("Rule batch limit must be between 1 and 500")
    now = datetime.now(UTC)
    evaluated = 0
    async with SessionFactory() as session:
        rules = (
            await session.scalars(
                select(NotificationAlertRule)
                .where(
                    NotificationAlertRule.enabled.is_(True),
                    NotificationAlertRule.metric_key.is_not(None),
                    NotificationAlertRule.next_evaluation_at <= now,
                )
                .order_by(NotificationAlertRule.next_evaluation_at)
                .limit(limit)
                .with_for_update(skip_locked=True)
            )
        ).all()
        for rule in rules:
            try:
                async with session.begin_nested():
                    await evaluate_rule(session, rule, now)
            except (SQLAlchemyError, ValueError) as exc:
                logger.warning(
                    "Alert rule evaluation unavailable",
                    extra={"rule_id": str(rule.id), "error_type": type(exc).__name__},
                )
                session.add(
                    NotificationAlertRuleEvaluation(
                        workspace_id=rule.workspace_id,
                        rule_id=rule.id,
                        status="unavailable",
                        observed_value=None,
                        condition_met=None,
                        evaluated_at=now,
                    )
                )
            rule.next_evaluation_at = now + timedelta(seconds=rule.evaluation_interval_seconds)
            evaluated += 1
        await session.commit()
    return {"evaluated": evaluated}
