"""Escalation target and scheduling contracts."""

from datetime import UTC, datetime, time, timedelta
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.notification_escalation import (
    EscalationPolicyInput,
    create_escalation_policy,
    update_escalation_policy,
)
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.notification import Notification, NotificationDelivery
from platform_api.notifications import escalation
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession


def _context(workspace_id) -> WorkspaceContext:
    return cast(
        WorkspaceContext,
        SimpleNamespace(
            workspace=SimpleNamespace(id=workspace_id),
            membership=SimpleNamespace(user_id=uuid4()),
            correlation_id="test-correlation",
        ),
    )


def _policy_payload(user_id, channel_id) -> EscalationPolicyInput:
    return EscalationPolicyInput(
        name="Primary",
        levels=[
            {
                "delay_seconds": 60,
                "recipient_user_ids": [user_id],
                "channel_ids": [channel_id],
            }
        ],
        timezone="Africa/Nairobi",
    )


def test_policy_rejects_invalid_levels_and_quiet_hours() -> None:
    level = {
        "delay_seconds": 60,
        "recipient_user_ids": [uuid4()],
        "channel_ids": [uuid4()],
    }
    EscalationPolicyInput(name="Primary", levels=[level], timezone="Africa/Nairobi")
    with pytest.raises(ValidationError):
        EscalationPolicyInput(name="Invalid", levels=[level, level])
    with pytest.raises(ValidationError):
        EscalationPolicyInput(name="Invalid", levels=[level], quiet_hours_start=time(22))


@pytest.mark.asyncio
async def test_escalation_policy_create_and_update_validate_targets() -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    channel_id = uuid4()
    context = _context(workspace_id)
    added: list[object] = []
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalars=AsyncMock(
                side_effect=[
                    SimpleNamespace(all=MagicMock(return_value=[user_id])),
                    SimpleNamespace(all=MagicMock(return_value=[channel_id])),
                    SimpleNamespace(all=MagicMock(return_value=[user_id])),
                    SimpleNamespace(all=MagicMock(return_value=[channel_id])),
                ]
            ),
            scalar=AsyncMock(),
            add=added.append,
            flush=AsyncMock(),
            commit=AsyncMock(),
            refresh=AsyncMock(),
        ),
    )

    async def flush() -> None:
        for item in added:
            if getattr(item, "id", None) is None:
                item.id = uuid4()

    session.flush.side_effect = flush
    payload = _policy_payload(user_id, channel_id)
    created = await create_escalation_policy(workspace_id, payload, context, session)
    policy = next(item for item in added if hasattr(item, "levels"))
    session.scalar.return_value = policy

    updated = await update_escalation_policy(workspace_id, policy.id, payload, context, session)

    assert created["data"]["timezone"] == "Africa/Nairobi"
    assert updated["data"]["levels"][0]["recipient_user_ids"] == [str(user_id)]
    assert session.commit.await_count == 2


@pytest.mark.asyncio
async def test_escalation_policy_rejects_duplicate_recipients() -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    payload = _policy_payload(user_id, uuid4()).model_copy(
        update={
            "levels": [
                _policy_payload(user_id, uuid4())
                .levels[0]
                .model_copy(update={"recipient_user_ids": [user_id, user_id]})
            ]
        }
    )
    session = cast(AsyncSession, SimpleNamespace(scalars=AsyncMock()))

    with pytest.raises(HTTPException) as error:
        await create_escalation_policy(
            workspace_id,
            payload,
            _context(workspace_id),
            session,
        )
    assert error.value.status_code == 422


def test_quiet_hours_cross_midnight() -> None:
    before_midnight = datetime(2026, 12, 9, 20, 0, tzinfo=UTC)
    assert escalation._in_quiet_hours(before_midnight, "Africa/Nairobi", time(22), time(7))
    assert not escalation._in_quiet_hours(before_midnight, "Africa/Nairobi", time(8), time(18))


@pytest.mark.asyncio
async def test_due_escalation_creates_only_targeted_notification_and_delivery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    recipient_id = uuid4()
    channel_id = uuid4()
    now = datetime.now(UTC)
    alert = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        status="firing",
        started_at=now - timedelta(minutes=2),
        escalation_level=0,
        escalated_at=None,
        severity="critical",
    )
    policy = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        levels=[
            {
                "delay_seconds": 60,
                "recipient_user_ids": [str(recipient_id)],
                "channel_ids": [str(channel_id)],
            }
        ],
        timezone="UTC",
        quiet_hours_start=None,
        quiet_hours_end=None,
        repeat_interval_seconds=3600,
    )
    channel = SimpleNamespace(id=channel_id, channel_type="email", enabled=True)
    added: list[object] = []

    class Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, _statement):
            return SimpleNamespace(all=lambda: [(alert, SimpleNamespace(), policy)])

        async def get(self, _model, _key):
            return SimpleNamespace(slug="example", deleted_at=None)

        async def scalars(self, _statement):
            if self.calls == 0:
                self.calls += 1
                return SimpleNamespace(all=lambda: [recipient_id])
            return SimpleNamespace(all=lambda: [channel])

        def add(self, value):
            added.append(value)

        async def flush(self):
            for value in added:
                if isinstance(value, Notification) and value.id is None:
                    value.id = uuid4()

        async def commit(self):
            return None

        calls = 0

    monkeypatch.setattr(escalation, "SessionFactory", Session)
    result = await escalation.process_due_escalations()
    assert result == {"escalated": 1}
    notifications = [item for item in added if isinstance(item, Notification)]
    deliveries = [item for item in added if isinstance(item, NotificationDelivery)]
    assert len(notifications) == len(deliveries) == 1
    assert notifications[0].user_id == recipient_id
    assert deliveries[0].channel_id == channel_id
    assert alert.escalation_level == 1
