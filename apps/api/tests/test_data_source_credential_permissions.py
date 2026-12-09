from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from platform_api.api.v1.endpoints.data_sources import create_source
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.schemas.resources import DataSourceCreate


@pytest.mark.asyncio
async def test_data_source_creation_requires_credential_use_permission(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    credential_id = uuid4()
    connector_id = uuid4()
    context = WorkspaceContext(
        principal=SimpleNamespace(principal_type="user"),
        workspace=SimpleNamespace(id=workspace_id),
        membership=SimpleNamespace(user_id=uuid4()),
        role=SimpleNamespace(key="editor"),
        permissions=frozenset({"data_sources.create"}),
        correlation_id="test-request",
    )
    repository = SimpleNamespace(get=AsyncMock(return_value=SimpleNamespace()))
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.data_sources.ConnectorRepository",
        lambda _session: repository,
    )
    session = SimpleNamespace(scalar=AsyncMock())
    request = Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/workspaces/sources",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )

    with pytest.raises(HTTPException) as error:
        await create_source(
            workspace_id,
            DataSourceCreate(
                connector_id=connector_id,
                credential_id=credential_id,
                name="Warehouse",
                configuration={},
            ),
            request,
            context,
            session,
        )

    assert error.value.status_code == 403
    session.scalar.assert_not_awaited()
