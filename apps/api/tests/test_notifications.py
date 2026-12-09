"""Focused Phase 11 notification registry and authorization checks."""

from collections.abc import Callable
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from platform_api.api.v1.endpoints import notifications
from platform_api.api.v1.endpoints.notifications import (
    _recipient_id,
    list_notifications,
    stream_notifications,
)
from platform_api.api.v1.router import router
from platform_api.core.workspace_context import get_workspace_context
from platform_api.models.audit import OutboxEvent
from platform_api.models.core import Workspace
from platform_api.models.notification import (
    Notification,
    NotificationChannel,
    NotificationDelivery,
    NotificationPreference,
)
from platform_api.notifications.engine import materialize_outbox_notification
from platform_api.orchestration import outbox
from sqlalchemy.exc import SQLAlchemyError


def _event(event_type: str, workspace_id: UUID | None = None) -> OutboxEvent:
    return OutboxEvent(
        id=uuid4(),
        workspace_id=workspace_id or uuid4(),
        event_type=event_type,
        aggregate_type="pipeline",
        aggregate_id=uuid4(),
        payload={"secret": "must never be rendered"},
        status="pending",
        attempt_count=0,
        available_at=datetime.now(UTC),
    )


@pytest.mark.asyncio
async def test_only_registered_events_reach_inbox_and_retry_is_idempotent() -> None:
    session = MagicMock()
    session.get = AsyncMock(return_value=Workspace(id=uuid4(), slug="test-workspace"))
    recipients = [uuid4(), uuid4()]
    session.scalars = AsyncMock(  # type: ignore[attr-defined]
        side_effect=[
            SimpleNamespace(all=lambda: recipients),
            SimpleNamespace(all=lambda: []),
            SimpleNamespace(all=lambda: []),
            SimpleNamespace(all=lambda: recipients),
            SimpleNamespace(all=lambda: []),
            SimpleNamespace(all=lambda: []),
        ]
    )
    session.flush = AsyncMock()
    session.scalar = AsyncMock(return_value=None)

    arbitrary = _event("user.supplied.arbitrary.event")
    assert await materialize_outbox_notification(session, arbitrary) == 0
    session.get.assert_not_called()

    registered = _event("pipeline.version_created")
    assert await materialize_outbox_notification(session, registered) == 2
    notifications = [call.args[0] for call in session.add.call_args_list]
    assert all(isinstance(item, Notification) for item in notifications)
    assert {item.user_id for item in notifications} == set(recipients)
    assert all(item.workspace_id == registered.workspace_id for item in notifications)
    assert all(item.resource_path == "/w/test-workspace/pipelines" for item in notifications)
    assert all(item.priority == 3 for item in notifications)
    assert all("secret" not in item.body for item in notifications)

    session.add.reset_mock()
    session.scalar = AsyncMock(return_value=uuid4())
    assert await materialize_outbox_notification(session, registered) == 0
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_registered_event_queues_enabled_channel_with_quiet_hours() -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    channel = NotificationChannel(
        id=uuid4(),
        workspace_id=workspace_id,
        name="Operations email",
        channel_type="email",
        enabled=True,
        configuration={},
    )
    preference = NotificationPreference(
        workspace_id=workspace_id,
        user_id=user_id,
        event_type="pipeline.run_failed",
        channel_type="email",
        frequency="daily",
        timezone="UTC",
        quiet_hours_start=datetime.strptime("08:00", "%H:%M").time(),
        quiet_hours_end=datetime.strptime("10:00", "%H:%M").time(),
    )
    session = MagicMock()
    session.get = AsyncMock(return_value=Workspace(id=workspace_id, slug="test"))
    session.scalars = AsyncMock(  # type: ignore[attr-defined]
        side_effect=[
            SimpleNamespace(all=lambda: [user_id]),
            SimpleNamespace(all=lambda: [preference]),
            SimpleNamespace(all=lambda: [channel]),
        ]
    )
    session.scalar = AsyncMock(return_value=None)
    session.flush = AsyncMock()

    created = await materialize_outbox_notification(
        session,
        _event("pipeline.run_failed", workspace_id),
    )

    assert created == 1
    records = [call.args[0] for call in session.add.call_args_list]
    notification = next(item for item in records if isinstance(item, Notification))
    delivery = next(item for item in records if isinstance(item, NotificationDelivery))
    assert notification.severity == "error"
    assert notification.priority == 2
    assert delivery.channel_id == channel.id
    assert delivery.user_id == user_id
    assert delivery.frequency == "daily"
    assert delivery.available_at.hour == 10


def test_notification_inbox_requires_user_membership_and_workspace_context() -> None:
    for context in (
        SimpleNamespace(membership=None, principal=SimpleNamespace(principal_type="user")),
        SimpleNamespace(
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="api_key"),
        ),
    ):
        with pytest.raises(HTTPException) as error:
            _recipient_id(context)
        assert error.value.status_code == 403

    def dependency_calls(dependant: object) -> set[object]:
        calls = {getattr(dependant, "call", None)}
        for child in getattr(dependant, "dependencies", []):
            calls.update(dependency_calls(child))
        return calls

    notification_routes = [
        route
        for route in router.routes
        if isinstance(route, APIRoute) and "/notifications" in route.path
    ]
    assert notification_routes
    assert all(
        get_workspace_context in dependency_calls(route.dependant) for route in notification_routes
    )


@pytest.mark.asyncio
async def test_inbox_query_scopes_workspace_recipient_and_search() -> None:
    workspace_id = uuid4()
    recipient_id = uuid4()
    context = SimpleNamespace(
        membership=SimpleNamespace(user_id=recipient_id),
        principal=SimpleNamespace(principal_type="user"),
    )
    session = MagicMock()
    session.scalar = AsyncMock(return_value=0)
    session.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: []))

    result = await list_notifications(
        workspace_id=workspace_id,
        context=context,
        session=session,
        search="sample%_",
    )

    assert result["data"]["items"] == []
    statement = session.scalar.call_args.args[0]
    compiled = statement.compile()
    assert workspace_id in compiled.params.values()
    assert recipient_id in compiled.params.values()
    assert any("sample\\%\\_" in str(value) for value in compiled.params.values())


@pytest.mark.asyncio
async def test_notification_stream_signals_only_the_authenticated_recipient(monkeypatch) -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    context = SimpleNamespace(
        membership=SimpleNamespace(user_id=user_id),
        principal=SimpleNamespace(principal_type="user"),
    )

    class _Connection:
        callback: Callable[[object, int, str, str], None] | None = None
        removed = False
        closed = False

        def is_closed(self) -> bool:
            return self.closed

        async def add_listener(self, _channel, callback) -> None:
            self.callback = callback

        async def remove_listener(self, _channel, _callback) -> None:
            self.removed = True

        async def close(self) -> None:
            self.closed = True

    connection = _Connection()
    monkeypatch.setattr(
        notifications,
        "_connect_notification_listener",
        AsyncMock(return_value=connection),
    )
    request = SimpleNamespace(is_disconnected=AsyncMock(return_value=False))

    response = await stream_notifications(
        workspace_id=workspace_id,
        context=context,
        request=request,
    )
    iterator = response.body_iterator
    assert response.media_type == "text/event-stream"
    assert await anext(iterator) == "event: refresh\ndata: {}\n\n"

    assert connection.callback is not None
    connection.callback(None, 0, "notification_created", f"{uuid4()}:{user_id}")
    assert connection.callback is not None
    connection.callback(None, 0, "notification_created", f"{workspace_id}:{user_id}")
    assert await anext(iterator) == "event: refresh\ndata: {}\n\n"

    await iterator.aclose()
    assert connection.removed
    assert connection.closed


@pytest.mark.asyncio
async def test_notification_database_failure_keeps_outbox_event_retryable(monkeypatch) -> None:
    event = _event("workspace.created")
    first_session = AsyncMock()
    first_session.scalars.side_effect = [
        SimpleNamespace(all=lambda: [event]),
        SimpleNamespace(all=lambda: []),
    ]
    first_session.begin_nested = MagicMock()
    first_session.begin_nested.return_value.__aenter__ = AsyncMock()
    first_session.begin_nested.return_value.__aexit__ = AsyncMock(return_value=False)
    second_session = AsyncMock()
    second_session.get.return_value = event
    sessions = iter([first_session, second_session])

    class _SessionContext:
        async def __aenter__(self):
            return next(sessions)

        async def __aexit__(self, _error_type, _error, _traceback):
            return False

    monkeypatch.setattr(outbox, "SessionFactory", _SessionContext)
    monkeypatch.setattr(
        outbox,
        "materialize_outbox_notification",
        AsyncMock(side_effect=SQLAlchemyError("database unavailable")),
    )
    result = await outbox.publish_pending_events()
    assert result == {"published": 0, "triggered": 0, "failed": 1}
    assert event.status == "retry"
