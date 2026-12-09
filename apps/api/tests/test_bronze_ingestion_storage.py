from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import platform_api.connectors.runtime as runtime
import pytest
from platform_api.connectors.base import ConnectorError, ConnectorResult
from platform_api.models.connector import DataSource
from platform_api.models.ingestion import IngestionRun
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_failed_bronze_write_does_not_advance_checkpoint(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    source = cast(DataSource, SimpleNamespace(id=uuid4(), workspace_id=workspace_id))
    run = cast(IngestionRun, SimpleNamespace(id=uuid4()))
    session_state = SimpleNamespace(scalar=AsyncMock(return_value=None), commit=AsyncMock())
    session = cast(AsyncSession, session_state)
    write = AsyncMock(side_effect=ConnectorError("RAW_OBJECT_WRITE_FAILED", "Unavailable"))
    monkeypatch.setattr(runtime, "get_raw_object_store", lambda: SimpleNamespace(put=write))

    with pytest.raises(ConnectorError, match="Unavailable"):
        await runtime.persist_batch(
            session,
            workspace_id,
            source,
            run,
            "orders",
            ConnectorResult(({"order_id": 7},)),
        )

    assert write.await_args is not None
    key = write.await_args.args[0]
    assert key.startswith(f"workspaces/{workspace_id}/bronze/{source.id}/{run.id}/")
    session_state.commit.assert_not_awaited()
