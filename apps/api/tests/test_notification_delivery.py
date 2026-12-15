"""Provider delivery and authorization regression tests."""

import hashlib
import hmac
import json
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import httpx
import pytest
from platform_api.api.v1.endpoints import notification_management
from platform_api.models.audit import AuditLog
from platform_api.models.core import User
from platform_api.models.notification import (
    Notification,
    NotificationChannel,
    NotificationDelivery,
    NotificationPreference,
)
from platform_api.notifications import delivery, worker
from platform_api.notifications.delivery import NotificationDeliveryError


def test_webhook_url_rejects_resolution_with_any_non_public_address(monkeypatch) -> None:
    monkeypatch.setattr(
        delivery,
        "get_settings",
        lambda: SimpleNamespace(notification_webhook_allowed_hosts=["hooks.example.test"]),
    )
    monkeypatch.setattr(
        delivery.socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [
            (2, 1, 6, "", ("8.8.8.8", 443)),
            (2, 1, 6, "", ("127.0.0.1", 443)),
        ],
    )

    with pytest.raises(NotificationDeliveryError, match="public IPs"):
        delivery.validated_webhook_url("https://hooks.example.test/events")


def test_pinned_connection_uses_resolved_ip_and_original_tls_hostname(monkeypatch) -> None:
    raw_socket = MagicMock()
    tls_socket = MagicMock()
    context = MagicMock()
    context.wrap_socket.return_value = tls_socket
    create_connection = MagicMock(return_value=raw_socket)
    monkeypatch.setattr(delivery.socket, "create_connection", create_connection)

    connection = delivery._PinnedHTTPSConnection(
        "hooks.example.test",
        "8.8.8.8",
        connect_timeout=3.0,
        read_timeout=10.0,
        context=context,
    )
    connection.connect()

    create_connection.assert_called_once_with(("8.8.8.8", 443), timeout=3.0)
    context.wrap_socket.assert_called_once_with(raw_socket, server_hostname="hooks.example.test")
    assert connection.sock is tls_socket


def test_pinned_sender_posts_json_and_returns_provider_receipt(monkeypatch) -> None:
    response = MagicMock(status=202)
    response.getheader.return_value = "provider-123"
    connection = MagicMock()
    connection.getresponse.return_value = response
    connection_type = MagicMock(return_value=connection)
    monkeypatch.setattr(delivery, "_PinnedHTTPSConnection", connection_type)
    target = delivery._ValidatedWebhookTarget(
        url="https://hooks.example.test/events?kind=alert",
        hostname="hooks.example.test",
        addresses=("8.8.8.8",),
        request_target="/events?kind=alert",
    )

    receipt = delivery._send_pinned_json(
        target,
        {"event_type": "pipeline.run_failed"},
        {"X-Core-Signature": "sha256=signature"},
    )

    connection.request.assert_called_once_with(
        "POST",
        "/events?kind=alert",
        body=b'{"event_type":"pipeline.run_failed"}',
        headers={"Content-Type": "application/json", "X-Core-Signature": "sha256=signature"},
    )
    connection.close.assert_called_once_with()
    assert receipt == delivery.DeliveryReceipt(True, "provider-123")


@pytest.mark.asyncio
async def test_webhook_delivery_passes_validated_addresses_to_pinned_sender(monkeypatch) -> None:
    workspace_id = uuid4()
    user = User(id=uuid4(), email="user@example.test", email_verified=True)
    channel = NotificationChannel(
        id=uuid4(),
        workspace_id=workspace_id,
        name="Operations",
        channel_type="webhook",
        configuration={},
    )
    notification = Notification(
        id=uuid4(),
        workspace_id=workspace_id,
        user_id=user.id,
        event_type="pipeline.run_failed",
        severity="error",
        priority=2,
        title="Pipeline run failed",
        body="Review the run.",
        created_at=datetime.now(UTC),
    )
    monkeypatch.setattr(
        delivery,
        "get_settings",
        lambda: SimpleNamespace(notification_webhook_allowed_hosts=["hooks.example.test"]),
    )
    monkeypatch.setattr(
        delivery.socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(2, 1, 6, "", ("8.8.8.8", 443))],
    )
    monkeypatch.setattr(
        delivery,
        "_channel_secret",
        AsyncMock(
            return_value={
                "url": "https://hooks.example.test/secret-path",
                "signing_secret": "test-signing-material",
            }
        ),
    )
    send = MagicMock(return_value=delivery.DeliveryReceipt(accepted=True))
    monkeypatch.setattr(delivery, "_send_pinned_json", send)

    await delivery.send_channel_notification(channel, notification, user)

    target = send.call_args.args[0]
    assert target.hostname == "hooks.example.test"
    assert target.addresses == ("8.8.8.8",)


@pytest.mark.asyncio
async def test_disabling_channel_erases_encrypted_credential_and_audits_action() -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    channel = NotificationChannel(
        id=uuid4(),
        workspace_id=workspace_id,
        created_by=user_id,
        name="Operations",
        channel_type="webhook",
        enabled=True,
        configuration={},
        encrypted_secret="encrypted-value",
        secret_key_version="key-version",
    )
    context = SimpleNamespace(
        workspace=SimpleNamespace(id=workspace_id),
        membership=SimpleNamespace(user_id=user_id),
        principal=SimpleNamespace(principal_type="user"),
        correlation_id="request-id",
    )
    session = MagicMock()
    session.scalar = AsyncMock(return_value=channel)
    session.add = MagicMock()
    session.commit = AsyncMock()

    response = await notification_management.disable_channel(
        workspace_id=workspace_id,
        channel_id=channel.id,
        context=context,
        session=session,
    )

    audit = next(
        item
        for item in (call.args[0] for call in session.add.call_args_list)
        if isinstance(item, AuditLog)
    )
    assert response["data"] == {"id": str(channel.id), "enabled": False}
    assert channel.enabled is False
    assert channel.encrypted_secret is None
    assert channel.secret_key_version is None
    assert audit.action == "notification.channel.disabled"


@pytest.mark.asyncio
async def test_saving_notification_preference_scopes_it_to_current_user() -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    context = SimpleNamespace(
        membership=SimpleNamespace(user_id=user_id),
        principal=SimpleNamespace(principal_type="user"),
    )
    session = MagicMock()
    session.scalar = AsyncMock(return_value=None)
    session.add = MagicMock()
    session.commit = AsyncMock()
    session.refresh = AsyncMock()

    response = await notification_management.save_preference(
        workspace_id=workspace_id,
        payload=notification_management.PreferenceUpdate(
            event_type="*",
            channel_type="email",
            frequency="daily",
            timezone="UTC",
        ),
        context=context,
        session=session,
    )

    preference = next(
        item
        for item in (call.args[0] for call in session.add.call_args_list)
        if isinstance(item, NotificationPreference)
    )
    assert preference.workspace_id == workspace_id
    assert preference.user_id == user_id
    assert response["data"]["frequency"] == "daily"


@pytest.mark.asyncio
async def test_webhook_channel_encrypts_endpoint_and_signing_secret(monkeypatch) -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    context = SimpleNamespace(
        principal=SimpleNamespace(principal_type="user"),
        membership=SimpleNamespace(user_id=user_id),
        correlation_id="request-id",
        workspace=SimpleNamespace(id=workspace_id),
    )
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.commit = AsyncMock()
    session.refresh = AsyncMock(
        side_effect=lambda item: setattr(item, "created_at", datetime.now(UTC))
    )
    encrypt = AsyncMock(return_value=("sealed-value", "key-version"))
    monkeypatch.setattr(
        notification_management,
        "validated_webhook_url",
        lambda value, **_kwargs: value,
    )
    monkeypatch.setattr(notification_management, "encrypt_credential_value", encrypt)

    await notification_management.create_channel(
        workspace_id=workspace_id,
        payload=notification_management.ChannelCreate(
            name="Operations",
            channel_type="webhook",
            url="https://hooks.example.test/secret-path",
            signing_secret="0123456789abcdef",
        ),
        context=context,
        session=session,
    )

    channel = next(
        item
        for item in (call.args[0] for call in session.add.call_args_list)
        if isinstance(item, NotificationChannel)
    )
    assert channel.configuration == {}
    assert channel.encrypted_secret is not None
    assert channel.secret_key_version is not None
    assert encrypt.await_args.args[0] == json.dumps(
        {
            "signing_secret": "0123456789abcdef",
            "url": "https://hooks.example.test/secret-path",
        },
        sort_keys=True,
        separators=(",", ":"),
    )


@pytest.mark.asyncio
async def test_webhook_delivery_signs_payload_from_encrypted_endpoint(monkeypatch) -> None:
    workspace_id = uuid4()
    user = User(id=uuid4(), email="user@example.test", email_verified=True)
    channel = NotificationChannel(
        id=uuid4(),
        workspace_id=workspace_id,
        name="Operations",
        channel_type="webhook",
        configuration={},
        created_at=datetime.now(UTC),
    )
    notification = Notification(
        id=uuid4(),
        workspace_id=workspace_id,
        user_id=user.id,
        event_type="pipeline.run_failed",
        severity="error",
        priority=2,
        title="Pipeline run failed",
        body="Review the run.",
        created_at=datetime.now(UTC),
    )
    signing_key = "test-signing-material"
    body_seen: dict[str, object] = {}

    async def handle(request: httpx.Request) -> httpx.Response:
        body = request.content
        body_seen["body"] = body
        body_seen["signature"] = request.headers["X-Core-Signature"]
        return httpx.Response(202, headers={"x-request-id": "provider-123"})

    monkeypatch.setattr(
        delivery,
        "_channel_secret",
        AsyncMock(
            return_value={
                "url": "https://hooks.example.test/secret-path",
                "signing_secret": signing_key,
            }
        ),
    )
    monkeypatch.setattr(
        delivery,
        "get_settings",
        lambda: SimpleNamespace(notification_webhook_allowed_hosts=["hooks.example.test"]),
    )
    monkeypatch.setattr(
        delivery.socket,
        "getaddrinfo",
        lambda *_args, **_kwargs: [(2, 1, 6, "", ("8.8.8.8", 443))],
    )
    receipt = await delivery.send_channel_notification(
        channel,
        notification,
        user,
        transport=httpx.MockTransport(handle),
    )

    expected_body = json.dumps(
        {
            "event_type": "pipeline.run_failed",
            "severity": "error",
            "priority": 2,
            "title": "Pipeline run failed",
            "body": "Review the run.",
            "resource_path": None,
            "created_at": notification.created_at.isoformat(),
        },
        separators=(",", ":"),
    ).encode()
    expected_signature = hmac.new(
        signing_key.encode(),
        expected_body,
        hashlib.sha256,
    ).hexdigest()
    assert receipt.accepted is True
    assert receipt.provider_message_id == "provider-123"
    assert body_seen["body"] == expected_body
    assert body_seen["signature"] == f"sha256={expected_signature}"


@pytest.mark.asyncio
async def test_test_channel_uses_a_timestamped_notification(monkeypatch) -> None:
    channel = NotificationChannel(
        id=uuid4(),
        workspace_id=uuid4(),
        name="Operations",
        channel_type="webhook",
        configuration={},
    )
    user = User(id=uuid4(), email="user@example.test", email_verified=True)
    send = AsyncMock(return_value=delivery.DeliveryReceipt(accepted=True))
    monkeypatch.setattr(delivery, "send_channel_notification", send)

    await delivery.send_test_channel_notification(channel, user)

    test_notification = send.await_args.args[1]
    assert isinstance(test_notification.created_at, datetime)


@pytest.mark.asyncio
async def test_smtp_delivery_reports_provider_acceptance(monkeypatch) -> None:
    channel = NotificationChannel(
        id=uuid4(),
        workspace_id=uuid4(),
        name="Email",
        channel_type="email",
        configuration={},
    )
    user = User(id=uuid4(), email="user@example.test", email_verified=True)
    notification = Notification(
        id=uuid4(),
        workspace_id=channel.workspace_id,
        user_id=user.id,
        event_type="pipeline.run_failed",
        title="Pipeline run failed",
        body="Review the run.",
    )
    settings = SimpleNamespace(
        smtp_from="no-reply@example.test", dashboard_public_url="https://core.example.test"
    )
    send = MagicMock()
    monkeypatch.setattr(delivery, "get_settings", lambda: settings)
    monkeypatch.setattr(delivery, "send_smtp", send)

    receipt = await delivery.send_channel_notification(channel, notification, user)

    assert receipt.accepted is True
    message = send.call_args.args[0]
    assert message["To"] == user.email
    assert message["Subject"] == "Core notification: Pipeline run failed"
    assert message.get_body(preferencelist=("plain",)) is not None
    assert message.get_body(preferencelist=("html",)) is not None


async def _run_failed_delivery(
    monkeypatch,
    *,
    previous_attempts: int,
    max_attempts: int,
) -> tuple[dict[str, int], NotificationDelivery, NotificationChannel]:
    workspace_id = uuid4()
    delivery_row = NotificationDelivery(
        id=uuid4(),
        workspace_id=workspace_id,
        notification_id=uuid4(),
        channel_id=uuid4(),
        user_id=uuid4(),
        channel_type="email",
        status="pending",
        attempt_count=previous_attempts,
        available_at=datetime.now(UTC),
    )
    channel = NotificationChannel(
        id=delivery_row.channel_id,
        workspace_id=workspace_id,
        name="Email",
        channel_type="email",
        enabled=True,
        configuration={},
    )
    notification = Notification(
        id=delivery_row.notification_id,
        workspace_id=workspace_id,
        user_id=delivery_row.user_id,
        event_type="pipeline.run_failed",
        title="Pipeline run failed",
        body="Review the run.",
    )
    user = User(
        id=delivery_row.user_id,
        email="user@example.test",
        email_verified=True,
        status="active",
        disabled_at=None,
    )
    claim_session = MagicMock()
    claim_session.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: [delivery_row]))
    claim_session.commit = AsyncMock()
    delivery_session = MagicMock()
    delivery_session.scalar = AsyncMock(side_effect=[delivery_row, uuid4()])
    delivery_session.get = AsyncMock(side_effect=[notification, channel, user])
    delivery_session.commit = AsyncMock()

    class SessionContext:
        def __init__(self, session) -> None:
            self.session = session

        async def __aenter__(self):
            return self.session

        async def __aexit__(self, *_args):
            return False

    sessions = iter((claim_session, delivery_session))
    monkeypatch.setattr(worker, "SessionFactory", lambda: SessionContext(next(sessions)))
    monkeypatch.setattr(
        worker,
        "get_settings",
        lambda: SimpleNamespace(
            notification_delivery_max_attempts=max_attempts,
            notification_delivery_lock_seconds=60,
        ),
    )
    monkeypatch.setattr(
        worker,
        "send_channel_notification",
        AsyncMock(side_effect=NotificationDeliveryError("provider unavailable")),
    )

    result = await worker.process_pending_deliveries()
    return result, delivery_row, channel


@pytest.mark.asyncio
async def test_delivery_failure_is_dead_lettered_at_the_attempt_limit(monkeypatch) -> None:
    result, delivery_row, channel = await _run_failed_delivery(
        monkeypatch,
        previous_attempts=0,
        max_attempts=1,
    )

    assert result == {"claimed": 1, "accepted": 0, "failed": 1, "dead_lettered": 1}
    assert delivery_row.status == "dead_letter"
    assert delivery_row.locked_until is None
    assert channel.availability == "unavailable"


@pytest.mark.asyncio
async def test_delivery_failure_schedules_a_bounded_retry(monkeypatch) -> None:
    result, delivery_row, channel = await _run_failed_delivery(
        monkeypatch,
        previous_attempts=0,
        max_attempts=3,
    )

    assert result == {"claimed": 1, "accepted": 0, "failed": 1, "dead_lettered": 0}
    assert delivery_row.status == "failed"
    assert delivery_row.available_at > datetime.now(UTC)
    assert delivery_row.locked_until is None
    assert channel.availability == "unavailable"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("channel_enabled", "active_membership"),
    [(False, True), (True, False)],
)
async def test_delivery_skips_disabled_channel_and_inactive_member(
    monkeypatch,
    channel_enabled: bool,
    active_membership: bool,
) -> None:
    workspace_id = uuid4()
    channel_id = uuid4()
    user_id = uuid4()
    delivery_row = NotificationDelivery(
        id=uuid4(),
        workspace_id=workspace_id,
        notification_id=uuid4(),
        channel_id=channel_id,
        user_id=user_id,
        channel_type="email",
        status="pending",
        attempt_count=1,
        available_at=datetime.now(UTC),
    )
    channel = NotificationChannel(
        id=channel_id,
        workspace_id=workspace_id,
        name="Operations",
        channel_type="email",
        enabled=channel_enabled,
        configuration={},
        created_at=datetime.now(UTC),
    )
    user = User(id=user_id, email="user@example.test", email_verified=True)
    claim_session = MagicMock()
    claim_session.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: [delivery_row]))
    claim_session.commit = AsyncMock()
    delivery_session = MagicMock()
    delivery_session.scalar = AsyncMock(
        side_effect=[delivery_row, object() if active_membership else None]
    )
    delivery_session.get = AsyncMock(
        side_effect=[
            Notification(id=delivery_row.notification_id),
            channel,
            user,
        ]
    )
    delivery_session.commit = AsyncMock()

    class SessionContext:
        def __init__(self, session) -> None:
            self.session = session

        async def __aenter__(self):
            return self.session

        async def __aexit__(self, *_args):
            return False

    sessions = iter((claim_session, delivery_session))
    monkeypatch.setattr(worker, "SessionFactory", lambda: SessionContext(next(sessions)))
    monkeypatch.setattr(
        worker,
        "get_settings",
        lambda: SimpleNamespace(
            notification_delivery_max_attempts=3,
            notification_delivery_lock_seconds=60,
        ),
    )
    send = AsyncMock()
    monkeypatch.setattr(worker, "send_channel_notification", send)

    result = await worker.process_pending_deliveries()

    assert result == {"claimed": 1, "accepted": 0, "failed": 0, "dead_lettered": 0}
    assert send.await_count == 0
    assert delivery_row.status == "skipped"


@pytest.mark.parametrize(
    ("frequency", "title"),
    [
        ("daily", "Daily notification digest"),
        ("weekly", "Weekly notification digest"),
    ],
)
def test_build_digest_notification_groups_daily_and_weekly_items(
    frequency: str,
    title: str,
) -> None:
    workspace_id = uuid4()
    user_id = uuid4()
    delivery = NotificationDelivery(
        id=uuid4(),
        workspace_id=workspace_id,
        notification_id=uuid4(),
        channel_id=uuid4(),
        user_id=user_id,
        channel_type="email",
        status="processing",
        frequency=frequency,
        attempt_count=1,
        available_at=datetime.now(UTC),
    )
    notifications = [
        Notification(
            id=uuid4(),
            workspace_id=workspace_id,
            user_id=user_id,
            event_type="pipeline.run_failed",
            category="pipeline",
            severity="error",
            priority=2,
            title="Pipeline run failed",
            body="Review the failed run.",
            created_at=datetime.now(UTC),
        ),
        Notification(
            id=uuid4(),
            workspace_id=workspace_id,
            user_id=user_id,
            event_type="storage.operation_failed",
            category="storage",
            severity="warning",
            priority=2,
            title="Storage operation failed",
            body="A storage operation failed.",
            created_at=datetime.now(UTC),
        ),
    ]

    digest = worker.build_digest_notification(delivery, notifications)

    assert digest.event_type == f"notification.digest.{frequency}"
    assert digest.category == "digest"
    assert digest.title == title
    assert "Pipeline run failed" in digest.body
    assert "Storage operation failed" in digest.body


@pytest.mark.asyncio
async def test_worker_accepts_two_daily_deliveries_as_one_digest(monkeypatch) -> None:
    workspace_id = uuid4()
    channel_id = uuid4()
    user_id = uuid4()
    deliveries = [
        NotificationDelivery(
            id=uuid4(),
            workspace_id=workspace_id,
            notification_id=uuid4(),
            channel_id=channel_id,
            user_id=user_id,
            channel_type="email",
            status="pending",
            frequency="daily",
            attempt_count=0,
            available_at=datetime.now(UTC),
        ),
        NotificationDelivery(
            id=uuid4(),
            workspace_id=workspace_id,
            notification_id=uuid4(),
            channel_id=channel_id,
            user_id=user_id,
            channel_type="email",
            status="pending",
            frequency="daily",
            attempt_count=0,
            available_at=datetime.now(UTC),
        ),
    ]
    notifications = [
        Notification(
            id=deliveries[index].notification_id,
            workspace_id=workspace_id,
            user_id=user_id,
            event_type="pipeline.run_failed",
            category="pipeline",
            severity="error",
            priority=2,
            title=f"Pipeline failure {index + 1}",
            body=f"Review run {index + 1}.",
            created_at=datetime.now(UTC),
        )
        for index in range(2)
    ]
    channel = NotificationChannel(
        id=channel_id,
        workspace_id=workspace_id,
        name="Email",
        channel_type="email",
        enabled=True,
        configuration={},
    )
    user = User(
        id=user_id,
        email="user@example.test",
        email_verified=True,
        status="active",
        disabled_at=None,
    )

    claim_session = MagicMock()
    claim_session.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: deliveries))
    claim_session.commit = AsyncMock()

    delivery_session = MagicMock()
    delivery_session.scalar = AsyncMock(side_effect=[deliveries[0], uuid4(), deliveries[1]])
    delivery_session.scalars = AsyncMock(return_value=SimpleNamespace(all=lambda: deliveries))
    delivery_session.get = AsyncMock(
        side_effect=[notifications[0], notifications[1], channel, user]
    )
    delivery_session.commit = AsyncMock()

    class SessionContext:
        def __init__(self, session) -> None:
            self.session = session

        async def __aenter__(self):
            return self.session

        async def __aexit__(self, *_args):
            return False

    sessions = iter((claim_session, delivery_session, delivery_session))
    monkeypatch.setattr(worker, "SessionFactory", lambda: SessionContext(next(sessions)))
    monkeypatch.setattr(
        worker,
        "get_settings",
        lambda: SimpleNamespace(
            notification_delivery_max_attempts=3,
            notification_delivery_lock_seconds=60,
        ),
    )
    send = AsyncMock(
        return_value=delivery.DeliveryReceipt(
            accepted=True,
            provider_message_id="digest-123",
        )
    )
    monkeypatch.setattr(worker, "send_channel_notification", send)

    result = await worker.process_pending_deliveries()

    assert result == {"claimed": 2, "accepted": 2, "failed": 0, "dead_lettered": 0}
    assert all(delivery_row.status == "accepted" for delivery_row in deliveries)
    assert send.await_count == 1
    digest = send.await_args.args[1]
    assert digest.title == "Daily notification digest"
    assert "Pipeline failure 1" in digest.body
    assert "Pipeline failure 2" in digest.body
