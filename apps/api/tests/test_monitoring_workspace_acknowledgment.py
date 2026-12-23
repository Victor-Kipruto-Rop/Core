"""Retries of workspace acknowledgment preserve the first audited action."""

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints.monitoring import (
    AlertActionRequest,
    acknowledge_workspace_alert,
)
from platform_api.core.workspace_context import WorkspaceContext
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_workspace_acknowledgment_reuses_existing_action() -> None:
    run_id = uuid4()
    existing = SimpleNamespace(
        action="acknowledged",
        created_at=datetime(2026, 12, 22, tzinfo=UTC),
        note="First acknowledgment",
    )
    session = AsyncMock()
    session.scalar.side_effect = [SimpleNamespace(id=run_id), existing]
    context = cast(WorkspaceContext, SimpleNamespace(correlation_id="fixture_request"))
    request = Request({"type": "http", "method": "POST", "path": "/", "headers": []})

    result = await acknowledge_workspace_alert(
        uuid4(),
        "pipeline_run",
        run_id,
        request,
        AlertActionRequest(note="Duplicate"),
        context,
        cast(AsyncSession, session),
    )

    assert result["data"] == {
        "fingerprint": f"pipeline_run:{run_id}",
        "action": "acknowledged",
        "acknowledged_at": existing.created_at.isoformat(),
        "note": "First acknowledgment",
    }
    assert "FOR UPDATE" in str(session.scalar.await_args_list[0].args[0])
    session.add.assert_not_called()
    session.commit.assert_not_awaited()
