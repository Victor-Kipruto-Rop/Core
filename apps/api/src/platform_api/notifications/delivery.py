"""Adapters for notification delivery to configured channels."""

import asyncio
import hashlib
import hmac
import html
import http.client
import ipaddress
import json
import logging
import smtplib
import socket
import ssl
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from email.message import EmailMessage
from typing import cast
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from platform_shared import get_settings

from ..core.credential_crypto import CredentialCryptoError, decrypt_credential_value
from ..email import send_smtp
from ..models.core import User
from ..models.notification import Notification, NotificationChannel

logger = logging.getLogger("platform_api.notifications.delivery")


class NotificationDeliveryError(RuntimeError):
    """A channel rejected or could not accept a notification."""


@dataclass(frozen=True)
class DeliveryReceipt:
    accepted: bool
    provider_message_id: str | None = None


@dataclass(frozen=True)
class _ValidatedWebhookTarget:
    url: str
    hostname: str
    addresses: tuple[str, ...]
    request_target: str


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(
        self,
        hostname: str,
        address: str,
        *,
        connect_timeout: float,
        read_timeout: float,
        context: ssl.SSLContext | None = None,
    ) -> None:
        self._tls_context = context or ssl.create_default_context()
        self._read_timeout = read_timeout
        self._address = address
        self._connect_timeout = connect_timeout
        super().__init__(hostname, 443, timeout=read_timeout, context=self._tls_context)

    def connect(self) -> None:
        raw_socket = socket.create_connection(
            (self._address, self.port),
            timeout=self._connect_timeout,
        )
        try:
            tls_socket = self._tls_context.wrap_socket(raw_socket, server_hostname=self.host)
            tls_socket.settimeout(self._read_timeout)
        except OSError:
            raw_socket.close()
            raise
        self.sock = tls_socket


def _public_addresses(hostname: str) -> tuple[str, ...]:
    try:
        results = socket.getaddrinfo(hostname, None, type=socket.SOCK_STREAM)
    except OSError:
        return ()
    if not results:
        return ()
    addresses: list[str] = []
    for _, _, _, _, sockaddr in results:
        try:
            address = ipaddress.ip_address(sockaddr[0])
        except ValueError:
            return ()
        if not address.is_global:
            return ()
        value = str(address)
        if value not in addresses:
            addresses.append(value)
    return tuple(addresses)


def _validated_webhook_target(url: str, *, slack: bool = False) -> _ValidatedWebhookTarget:
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError as exc:
        raise NotificationDeliveryError("Channel URL is invalid.") from exc
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or port not in (None, 443)
        or parsed.fragment
    ):
        raise NotificationDeliveryError("Channel URL must be a public HTTPS endpoint.")
    hostname = parsed.hostname.lower().rstrip(".")
    if slack:
        if hostname != "hooks.slack.com" or not parsed.path.startswith("/services/"):
            raise NotificationDeliveryError("Slack channel URL is invalid.")
    else:
        allowed_hosts = set(get_settings().notification_webhook_allowed_hosts)
        if hostname not in allowed_hosts:
            raise NotificationDeliveryError("Webhook host is not on the configured allowlist.")
    addresses = _public_addresses(hostname)
    if not addresses:
        raise NotificationDeliveryError("Webhook host does not resolve exclusively to public IPs.")
    request_target = parsed.path or "/"
    if parsed.query:
        request_target = f"{request_target}?{parsed.query}"
    return _ValidatedWebhookTarget(
        url=url,
        hostname=hostname,
        addresses=addresses,
        request_target=request_target,
    )


def validated_webhook_url(url: str, *, slack: bool = False) -> str:
    return _validated_webhook_target(url, slack=slack).url


def _send_pinned_json(
    target: _ValidatedWebhookTarget,
    payload: Mapping[str, object],
    headers: Mapping[str, str],
) -> DeliveryReceipt:
    connection = _PinnedHTTPSConnection(
        target.hostname,
        target.addresses[0],
        connect_timeout=3.0,
        read_timeout=10.0,
    )
    try:
        connection.request(
            "POST",
            target.request_target,
            body=json.dumps(payload, separators=(",", ":")).encode("utf-8"),
            headers={"Content-Type": "application/json", **headers},
        )
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise http.client.HTTPException(
                f"Notification provider returned HTTP {response.status}."
            )
        return DeliveryReceipt(
            accepted=True,
            provider_message_id=response.getheader("x-request-id"),
        )
    finally:
        connection.close()


async def _channel_secret(channel: NotificationChannel) -> dict[str, str]:
    if not channel.encrypted_secret or not channel.secret_key_version:
        return {}
    try:
        value = await decrypt_credential_value(
            channel.encrypted_secret,
            channel.secret_key_version,
            channel.workspace_id,
            channel.id,
        )
    except CredentialCryptoError as exc:
        raise NotificationDeliveryError("Channel credentials could not be decrypted.") from exc
    try:
        decoded: object = json.loads(value)
    except json.JSONDecodeError as exc:
        raise NotificationDeliveryError("Channel credential configuration is invalid.") from exc
    if not isinstance(decoded, dict):
        raise NotificationDeliveryError("Channel credential configuration is invalid.")
    secret_items = cast(dict[str, object], decoded)
    if not all(isinstance(item, str) for item in secret_items.values()):
        raise NotificationDeliveryError("Channel credential configuration is invalid.")
    return {key: item for key, item in secret_items.items() if isinstance(item, str)}


async def send_channel_notification(
    channel: NotificationChannel,
    notification: Notification,
    user: User,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> DeliveryReceipt:
    if channel.channel_type == "email":
        if not user.email_verified:
            raise NotificationDeliveryError("Recipient email address is not verified.")
        message = EmailMessage()
        message["Subject"] = f"Core notification: {notification.title}"
        message["From"] = get_settings().smtp_from
        message["To"] = user.email
        dashboard_origin = get_settings().dashboard_public_url.rstrip("/")
        resource_url = (
            f"{dashboard_origin}{notification.resource_path}"
            if notification.resource_path and notification.resource_path.startswith("/w/")
            else None
        )
        resource_line = f"\n\nOpen in Core: {resource_url}" if resource_url else ""
        message.set_content(f"{notification.title}\n\n{notification.body}{resource_line}\n")
        safe_title = html.escape(notification.title)
        safe_body = html.escape(notification.body).replace("\n", "<br>")
        resource_button = (
            f'<p><a href="{html.escape(resource_url, quote=True)}" '
            'style="display:inline-block;padding:11px 16px;background:#18181b;'
            'border-radius:8px;color:#ffffff;text-decoration:none">Open in Core</a></p>'
            if resource_url
            else ""
        )
        message.add_alternative(
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            'style="background:#f4f4f5;font-family:Arial,sans-serif">'
            '<tr><td align="center" style="padding:28px 12px">'
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            'style="max-width:600px;background:#ffffff;border-radius:12px">'
            '<tr><td style="padding:28px;color:#18181b">'
            '<p style="font-size:13px;font-weight:700;letter-spacing:2px">CORE</p>'
            f'<h1 style="font-size:22px;line-height:1.3">{safe_title}</h1>'
            f'<p style="font-size:15px;line-height:1.6">{safe_body}</p>'
            f"{resource_button}"
            '<p style="font-size:12px;color:#71717a">This message was accepted by the '
            "email provider. Open Core to manage your notification preferences.</p>"
            "</td></tr></table></td></tr></table>",
            subtype="html",
        )
        try:
            await asyncio.to_thread(send_smtp, message)
        except (OSError, smtplib.SMTPException) as exc:
            raise NotificationDeliveryError("SMTP provider did not accept the message.") from exc
        return DeliveryReceipt(accepted=True)

    secret = await _channel_secret(channel)
    if channel.channel_type == "slack":
        target = await asyncio.to_thread(
            _validated_webhook_target,
            secret.get("url", ""),
            slack=True,
        )
        payload: dict[str, object] = {
            "text": f"*{notification.title}*\n{notification.body}",
        }
        headers: dict[str, str] = {}
    elif channel.channel_type == "webhook":
        target = await asyncio.to_thread(
            _validated_webhook_target,
            secret.get("url", ""),
        )
        body = json.dumps(
            {
                "event_type": notification.event_type,
                "severity": notification.severity,
                "priority": notification.priority,
                "title": notification.title,
                "body": notification.body,
                "resource_path": notification.resource_path,
                "created_at": notification.created_at.isoformat(),
            },
            separators=(",", ":"),
        ).encode("utf-8")
        signing_secret = secret.get("signing_secret")
        if not signing_secret:
            raise NotificationDeliveryError("Webhook signing secret is not configured.")
        signature = hmac.new(
            signing_secret.encode("utf-8"),
            body,
            hashlib.sha256,
        ).hexdigest()
        headers = {"X-Core-Signature": f"sha256={signature}"}
        payload = json.loads(body)
    else:
        raise NotificationDeliveryError("Unsupported notification channel.")

    try:
        if transport is None:
            return await asyncio.to_thread(_send_pinned_json, target, payload, headers)
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(10.0, connect=3.0),
            follow_redirects=False,
            transport=transport,
        ) as client:
            response = await client.post(target.url, json=payload, headers=headers)
            response.raise_for_status()
    except (httpx.HTTPError, http.client.HTTPException, OSError) as exc:
        logger.warning(
            "Notification provider rejected delivery",
            extra={"channel_type": channel.channel_type, "error_type": type(exc).__name__},
        )
        raise NotificationDeliveryError(
            "Notification provider did not accept the message."
        ) from exc
    message_id = response.headers.get("x-request-id")
    return DeliveryReceipt(accepted=True, provider_message_id=message_id)


def encode_channel_secret(values: Mapping[str, str]) -> str:
    return json.dumps(dict(values), sort_keys=True, separators=(",", ":"))


async def send_test_channel_notification(
    channel: NotificationChannel,
    user: User,
) -> DeliveryReceipt:
    test_notification = Notification(
        id=UUID(int=0),
        workspace_id=channel.workspace_id,
        user_id=user.id,
        event_type="notification.channel_test",
        category="system",
        severity="informational",
        priority=3,
        title="Core channel test",
        body="This message verifies that the notification channel can accept messages.",
        resource_path=None,
        created_at=datetime.now(UTC),
    )
    return await send_channel_notification(channel, test_notification, user)
