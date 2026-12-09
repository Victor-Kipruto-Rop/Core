from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from platform_api.connectors.base import (
    ConnectorResult,
    ExtractContext,
    StreamDefinition,
)
from platform_api.connectors.runtime import (
    execute_sync,
    persist_schema,
    resolve_credential,
)
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("kind", "cleartext"),
    [
        ("postgresql", "password"),
        ("s3", '{"access_key_id":"access","secret_access_key":"secret"}'),
        ("http", "bearer-token"),
        ("custom", "custom-token"),
    ],
)
async def test_resolve_credential_supported_formats(
    monkeypatch: pytest.MonkeyPatch,
    kind: str,
    cleartext: str,
) -> None:
    credential_id = uuid4()
    credential = SimpleNamespace(
        id=uuid4(),
        credential_type=kind,
        encrypted_payload="payload",
    )
    version = SimpleNamespace(
        encrypted_payload="payload",
        encryption_key_version="v1",
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[credential, version]),
    )
    monkeypatch.setattr(
        "platform_api.connectors.runtime.decrypt_credential_value",
        AsyncMock(return_value=cleartext),
    )
    result = await resolve_credential(
        cast(AsyncSession, session),
        uuid4(),
        credential_id,
    )
    assert isinstance(result, dict)


@pytest.mark.asyncio
async def test_execute_sync_success_path_with_fake_connector(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    source = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        status="draft",
        last_successful_sync_at=None,
    )
    run = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        mode="full_refresh",
        status="queued",
        started_at=None,
        completed_at=None,
        cancel_requested=False,
        checkpoint_snapshot={},
        records_extracted=0,
        batches_written=0,
    )

    class Connector:
        async def test_connection(self) -> ConnectorResult:
            return ConnectorResult(())

        async def discover(self) -> tuple[StreamDefinition, ...]:
            return (
                StreamDefinition(
                    "orders",
                    (),
                    ("id",),
                    None,
                    {},
                ),
            )

        async def extract(self, _context: ExtractContext) -> AsyncIterator[ConnectorResult]:
            yield ConnectorResult(
                ({"order_id": 1},),
                {"offset": 1},
            )

    checkpoint = SimpleNamespace(checkpoint_value={"offset": 0})
    session = SimpleNamespace(
        commit=AsyncMock(),
        refresh=AsyncMock(),
        rollback=AsyncMock(),
        scalar=AsyncMock(side_effect=[checkpoint]),
    )
    monkeypatch.setattr(
        "platform_api.connectors.runtime.persist_schema",
        AsyncMock(return_value=[{"name": "orders", "fields": []}]),
    )
    monkeypatch.setattr(
        "platform_api.connectors.runtime.persist_batch",
        AsyncMock(),
    )

    result = await execute_sync(
        cast(AsyncSession, session),
        workspace_id,
        cast(object, source),
        cast(object, Connector()),
        cast(object, run),
        limit=10,
        batch_size=100,
    )
    assert result.status == "succeeded"
    assert source.status == "active"


@pytest.mark.asyncio
async def test_persist_schema_creates_stream_and_first_version() -> None:
    workspace_id = uuid4()
    source = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        schema_metadata={},
    )
    from platform_api.connectors.base import FieldDefinition, StreamDefinition

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[None, None]),
        add=AsyncMock(),
        flush=AsyncMock(),
        commit=AsyncMock(),
    )
    session.add = lambda _row: None
    streams = await persist_schema(
        cast(AsyncSession, session),
        workspace_id,
        cast(object, source),
        (
            StreamDefinition(
                "orders",
                (FieldDefinition("order_id", "integer", False),),
                ("order_id",),
                None,
                {},
            ),
        ),
        commit=True,
    )
    assert streams[0]["name"] == "orders"
    assert source.schema_metadata["streams"][0]["name"] == "orders"
