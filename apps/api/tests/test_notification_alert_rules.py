"""Workspace rule evaluation and alert transition contracts."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.notification_alerts import (
    AlertAssignment,
    AlertRuleInput,
    AlertSilence,
    acknowledge_notification_alert,
    assign_notification_alert,
    create_alert_rule,
    get_notification_alert,
    list_alert_metrics,
    list_notification_alerts,
    rule_evaluations,
    silence_notification_alert,
)
from platform_api.api.v1.endpoints.notification_alerts import (
    test_alert_rule as preview_alert_rule,
)
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.audit import OutboxEvent
from platform_api.models.notification import NotificationAlert, NotificationAlertRule
from platform_api.notifications.alert_rules import (
    evaluate_rule,
    resolve_rule_alert,
    threshold_met,
    valid_metric_key,
)
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession


def _rule() -> NotificationAlertRule:
    return NotificationAlertRule(
        id=uuid4(),
        workspace_id=uuid4(),
        name="Recent failed pipelines",
        metric_key="pipeline.failed_1h",
        operator="gte",
        threshold=2,
        severity="warning",
        evaluation_interval_seconds=60,
        pending_seconds=0,
        enabled=True,
        next_evaluation_at=datetime.now(UTC),
    )


def _context(workspace_id: UUID) -> WorkspaceContext:
    return cast(
        WorkspaceContext,
        SimpleNamespace(
            workspace=SimpleNamespace(id=workspace_id),
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            correlation_id="test-correlation",
        ),
    )


def _alert(workspace_id: UUID) -> NotificationAlert:
    now = datetime.now(UTC)
    return NotificationAlert(
        id=uuid4(),
        workspace_id=workspace_id,
        source="workspace_metric",
        fingerprint="test-alert",
        alert_name="Failed pipelines",
        severity="warning",
        status="firing",
        summary="Threshold reached",
        labels={},
        annotations={},
        started_at=now,
        last_seen_at=now,
        escalation_level=0,
    )


def test_rule_input_only_accepts_workspace_safe_metrics() -> None:
    assert valid_metric_key("pipeline.failed_1h")
    assert valid_metric_key("event:ingestion.failed")
    assert not valid_metric_key("event:alert.firing")
    assert not valid_metric_key("up")
    with pytest.raises(ValidationError):
        AlertRuleInput(name="Unsafe", metric_key="up", operator="gt", threshold=0)
    with pytest.raises(ValidationError):
        AlertRuleInput(
            name="Infinite", metric_key="pipeline.failed_1h", operator="gt", threshold=float("inf")
        )
    assert threshold_met(2.0, "gte", 2.0)
    assert not threshold_met(1.0, "gte", 2.0)


@pytest.mark.asyncio
async def test_alert_rule_create_and_preview(monkeypatch: pytest.MonkeyPatch) -> None:
    workspace_id = uuid4()
    context = _context(workspace_id)
    added: list[object] = []

    async def flush() -> None:
        for item in added:
            if isinstance(item, NotificationAlertRule) and item.id is None:
                item.id = uuid4()

    session = cast(
        AsyncSession,
        SimpleNamespace(
            add=added.append,
            flush=flush,
            commit=AsyncMock(),
            refresh=AsyncMock(),
            scalar=AsyncMock(),
        ),
    )
    payload = AlertRuleInput(
        name="Failed pipelines",
        metric_key="pipeline.failed_1h",
        operator="gte",
        threshold=2,
    )

    created = await create_alert_rule(workspace_id, payload, context, session)
    rule = next(item for item in added if isinstance(item, NotificationAlertRule))
    assert created["data"]["name"] == "Failed pipelines"
    assert rule.workspace_id == workspace_id
    assert rule.created_by == context.membership.user_id
    assert (await list_alert_metrics(workspace_id, context))["data"]

    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.notification_alerts.workspace_metric_value",
        AsyncMock(return_value=2.0),
    )
    session.scalar.return_value = rule
    preview = await preview_alert_rule(workspace_id, rule.id, context, session)
    assert preview["data"] == {
        "observed_value": 2.0,
        "condition_met": True,
        "meaning": "preview_only_no_alert_state_change",
    }


@pytest.mark.asyncio
async def test_alert_lists_evaluations_and_missing_detail() -> None:
    workspace_id = uuid4()
    rule = _rule()
    now = datetime.now(UTC)
    evaluation = SimpleNamespace(
        id=uuid4(),
        status="ok",
        observed_value=0,
        condition_met=False,
        evaluated_at=now,
    )
    alert = _alert(workspace_id)
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[rule, 3, None, None]),
            scalars=AsyncMock(
                side_effect=[
                    SimpleNamespace(all=MagicMock(return_value=[evaluation])),
                    SimpleNamespace(all=MagicMock(return_value=[])),
                ]
            ),
        ),
    )

    evaluations = await rule_evaluations(workspace_id, rule.id, None, session)
    alerts = await list_notification_alerts(workspace_id, None, session)
    assert evaluations["data"]["total"] == 3
    assert evaluations["data"]["items"][0]["status"] == "ok"
    assert alerts["data"] == {"items": [], "total": 0}
    with pytest.raises(HTTPException) as error:
        await get_notification_alert(workspace_id, alert.id, None, session)
    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_acknowledge_and_assign_alert_to_active_member() -> None:
    workspace_id = uuid4()
    alert = _alert(workspace_id)
    user_id = uuid4()
    added: list[object] = []
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalar=AsyncMock(side_effect=[alert, alert, user_id]),
            add=added.append,
            commit=AsyncMock(),
        ),
    )
    context = _context(workspace_id)

    acknowledged = await acknowledge_notification_alert(workspace_id, alert.id, context, session)
    assigned = await assign_notification_alert(
        workspace_id, alert.id, AlertAssignment(user_id=user_id), context, session
    )

    assert acknowledged["data"]["status"] == "acknowledged"
    assert assigned["data"]["assigned_to"] == str(user_id)
    assert alert.acknowledged_by == context.membership.user_id
    assert len(added) == 2
    assert session.commit.await_count == 2


@pytest.mark.asyncio
async def test_rule_firing_and_resolution_emit_once_with_no_payload() -> None:
    now = datetime.now(UTC)
    rule = _rule()
    added: list[object] = []

    async def flush() -> None:
        for item in added:
            if isinstance(item, NotificationAlert) and item.id is None:
                item.id = uuid4()

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[2, None]),
        add=lambda item: added.append(item),
        flush=flush,
    )
    result = await evaluate_rule(cast(AsyncSession, session), rule, now)
    assert result.condition_met is True
    alert = next(item for item in added if isinstance(item, NotificationAlert))
    assert alert.status == "firing"
    assert alert.workspace_id == rule.workspace_id
    events = [item for item in added if isinstance(item, OutboxEvent)]
    assert [item.event_type for item in events] == ["alert.firing"]
    assert events[0].payload == {}

    added.clear()
    session.scalar = AsyncMock(side_effect=[2, alert])
    await evaluate_rule(cast(AsyncSession, session), rule, now + timedelta(minutes=1))
    assert not any(isinstance(item, OutboxEvent) for item in added)

    added.clear()
    session.scalar = AsyncMock(side_effect=[0, alert])
    await evaluate_rule(cast(AsyncSession, session), rule, now + timedelta(minutes=2))
    assert alert.status == "resolved"
    assert [item.event_type for item in added if isinstance(item, OutboxEvent)] == [
        "alert.resolved"
    ]


@pytest.mark.asyncio
async def test_pending_rule_resolves_without_recovery_message() -> None:
    now = datetime.now(UTC)
    rule = _rule()
    rule.pending_seconds = 300
    pending = NotificationAlert(
        id=uuid4(),
        workspace_id=rule.workspace_id,
        rule_id=rule.id,
        source="workspace_metric",
        fingerprint=f"workspace_rule:{rule.id}",
        alert_name=rule.name,
        severity=rule.severity,
        status="pending",
        summary="Threshold reached",
        value=2,
        labels={},
        annotations={},
        started_at=now,
        last_seen_at=now,
        escalation_level=0,
    )
    session = SimpleNamespace(scalar=AsyncMock(side_effect=[0, pending]), add=MagicMock())
    await evaluate_rule(cast(AsyncSession, session), rule, now + timedelta(minutes=1))
    assert pending.status == "resolved"
    assert all(not isinstance(call.args[0], OutboxEvent) for call in session.add.call_args_list)


@pytest.mark.asyncio
async def test_disabling_rule_resolves_active_alert() -> None:
    now = datetime.now(UTC)
    rule = _rule()
    alert = NotificationAlert(
        id=uuid4(),
        workspace_id=rule.workspace_id,
        rule_id=rule.id,
        source="workspace_metric",
        fingerprint=f"workspace_rule:{rule.id}",
        alert_name=rule.name,
        severity=rule.severity,
        status="firing",
        summary="Threshold reached",
        value=2,
        labels={},
        annotations={},
        started_at=now,
        last_seen_at=now,
        escalation_level=0,
    )
    session = SimpleNamespace(scalar=AsyncMock(return_value=alert), add=MagicMock())
    await resolve_rule_alert(cast(AsyncSession, session), rule, now)
    assert alert.status == "resolved"
    assert alert.resolved_at == now
    assert session.add.call_args.args[0].event_type == "alert.resolved"


@pytest.mark.asyncio
async def test_silence_requires_future_time_and_can_be_cleared() -> None:
    workspace_id = uuid4()
    alert_id = uuid4()
    now = datetime.now(UTC)
    alert = NotificationAlert(
        id=alert_id,
        workspace_id=workspace_id,
        source="workspace_metric",
        fingerprint="test",
        alert_name="Test",
        severity="warning",
        status="firing",
        summary="Test",
        labels={},
        annotations={},
        started_at=now,
        last_seen_at=now,
        escalation_level=0,
    )
    context = cast(
        WorkspaceContext,
        SimpleNamespace(
            workspace=SimpleNamespace(id=workspace_id),
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            correlation_id="test",
        ),
    )
    session = cast(
        AsyncSession,
        SimpleNamespace(scalar=AsyncMock(return_value=alert), add=MagicMock(), commit=AsyncMock()),
    )
    with pytest.raises(HTTPException) as exc:
        await silence_notification_alert(
            workspace_id, alert_id, AlertSilence(until=now - timedelta(seconds=1)), context, session
        )
    assert exc.value.status_code == 422
    future = now + timedelta(hours=1)
    await silence_notification_alert(
        workspace_id, alert_id, AlertSilence(until=future), context, session
    )
    assert alert.silenced_until == future
    await silence_notification_alert(
        workspace_id, alert_id, AlertSilence(until=None), context, session
    )
    assert alert.silenced_until is None
