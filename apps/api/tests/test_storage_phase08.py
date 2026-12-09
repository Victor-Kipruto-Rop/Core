from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.storage import (
    StorageConnectionCreate,
    create_storage_connection,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.storage import StorageConnection


def workspace_context(permission_keys: frozenset[str]) -> WorkspaceContext:
    membership = SimpleNamespace(user_id=uuid4())
    principal = Principal(
        "user-1",
        "user",
        "subject-1",
        "issuer",
        "user@example.test",
        "User",
    )
    return WorkspaceContext(
        principal=principal,
        workspace=SimpleNamespace(id=uuid4(), status="active"),
        membership=membership,
        role=SimpleNamespace(id=uuid4(), key="owner"),
        permissions=permission_keys,
        correlation_id="test-request",
    )


@pytest.mark.asyncio
async def test_storage_connection_rejects_unknown_provider() -> None:
    context = workspace_context(frozenset({"storage.connections.manage"}))
    session = SimpleNamespace()

    with pytest.raises(HTTPException) as error:
        await create_storage_connection(
            StorageConnectionCreate(
                name="Warehouse",
                provider="azure_blob",
                bucket="warehouse",
            ),
            context,
            session,
        )

    assert error.value.status_code == 422


@pytest.mark.asyncio
async def test_storage_connection_persists_workspace_scoped_reference(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = workspace_context(frozenset({"storage.connections.manage", "credentials.use"}))
    credential_id = uuid4()
    credential = SimpleNamespace(
        id=credential_id,
        workspace_id=context.workspace.id,
        status="active",
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[credential, None]),
        add=SimpleNamespace(),
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    session.added_rows = []
    session.add = lambda row: session.added_rows.append(row)

    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_storage_credentials",
        lambda **_kwargs: {"endpoint": "https://s3.example.test"},
    )

    response = await create_storage_connection(
        StorageConnectionCreate(
            name="Warehouse",
            provider="aws_s3",
            endpoint="https://s3.example.test",
            bucket="warehouse",
            credential_id=credential_id,
        ),
        context,
        session,
    )

    row = next(row for row in session.added_rows if isinstance(row, StorageConnection))
    assert isinstance(row, StorageConnection)
    assert row.workspace_id == context.workspace.id
    assert row.bucket == "warehouse"
    assert response["data"]["provider"] == "aws_s3"
    session.flush.assert_awaited_once()


@pytest.mark.asyncio
async def test_storage_connection_rejects_foreign_credential() -> None:
    context = workspace_context(frozenset({"storage.connections.manage", "credentials.use"}))
    session = SimpleNamespace(scalar=AsyncMock(return_value=None))

    with pytest.raises(HTTPException) as error:
        await create_storage_connection(
            StorageConnectionCreate(
                name="Foreign bucket",
                provider="minio",
                endpoint="http://minio:9000",
                bucket="test-bucket",
                credential_id=uuid4(),
            ),
            context,
            session,
        )

    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_storage_connection_requires_credential_use_permission() -> None:
    context = workspace_context(frozenset({"storage.connections.manage"}))
    session = SimpleNamespace(scalar=AsyncMock())

    with pytest.raises(HTTPException) as error:
        await create_storage_connection(
            StorageConnectionCreate(
                name="Scoped bucket",
                provider="minio",
                endpoint="http://minio:9000",
                bucket="test-bucket",
                credential_id=uuid4(),
            ),
            context,
            session,
        )

    assert error.value.status_code == 403
    session.scalar.assert_not_awaited()
