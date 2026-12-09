from __future__ import annotations

import hashlib
import hmac
from collections.abc import AsyncIterator, Mapping
from typing import cast

from pydantic import Field

from .base import (
    BaseConnector,
    ConnectorCapabilities,
    ConnectorConfig,
    ConnectorError,
    ConnectorResult,
    ExtractContext,
    StreamDefinition,
)


class WebhookConfig(ConnectorConfig):
    stream_name: str = Field(default="events", min_length=1, max_length=255)


class WebhookConnector(BaseConnector[WebhookConfig]):
    key = "webhooks"
    name = "Webhooks"
    category = "streaming"
    config_model = WebhookConfig
    capabilities = ConnectorCapabilities(
        test=False,
        discover=False,
        preview=False,
        full_refresh=False,
        incremental=True,
        webhooks=True,
    )

    async def test_connection(self) -> ConnectorResult:
        raise ConnectorError("INBOUND_CONNECTOR", "Webhook sources accept signed inbound events.")

    async def discover(self) -> tuple[StreamDefinition, ...]:
        raise ConnectorError(
            "INBOUND_CONNECTOR", "Webhook payload schemas are learned from received events."
        )

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream, limit
        raise ConnectorError(
            "INBOUND_CONNECTOR", "Webhook payloads are only available after receipt."
        )

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        del context
        if False:
            yield ConnectorResult(())
        raise ConnectorError(
            "INBOUND_CONNECTOR", "Use the authenticated webhook ingestion endpoint."
        )


def webhook_records(payload: object) -> tuple[Mapping[str, object], ...]:
    if isinstance(payload, Mapping):
        return (cast(Mapping[str, object], payload),)
    if isinstance(payload, list):
        items = cast(list[object], payload)
        if all(isinstance(item, Mapping) for item in items):
            return tuple(cast(Mapping[str, object], item) for item in items)
    raise ConnectorError(
        "INVALID_WEBHOOK_PAYLOAD", "Webhook payload must be an object or an array of objects."
    )


def verify_webhook_signature(secret: str, payload: bytes, signature: str) -> bool:
    expected = "sha256=" + hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(signature, expected)
