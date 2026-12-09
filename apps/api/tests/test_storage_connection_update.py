"""Workspace permission and default-selection behavior for storage updates."""

from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.storage import (
    StorageConnectionUpdate,
    update_storage_connection,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from platform_api.models.storage import StorageConnection
from sqlalchemy.ext.asyncio import AsyncSession


def _context(*, credentials_use: bool = False) -> WorkspaceContext:
    permissions = {"storage.connections.manage"}
    if credentials_use:
        permissions.add("credentials.use")
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=uuid4(), status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset(permissions),
        correlation_id="storage-update-test",
    )


def _connection(workspace_id: object, *, is_default: bool) -> StorageConnection:
    return cast(
        StorageConnection,
        SimpleNamespace(
            id=uuid4(),
            workspace_id=workspace_id,
            name="Primary",
            provider="minio",
            endpoint="http://minio:9000",
            region="us-east-1",
            bucket="private-bucket",
            base_prefix="",
            credential_id=None,
            status="configured",
            health_status="healthy",
            last_tested_at=None,
            read_enabled=True,
            write_enabled=True,
            is_default=is_default,
            configuration_version=2,
        ),
    )


@pytest.mark.asyncio
async def test_setting_new_default_clears_previous_workspace_default() -> None:
    context = _context()
    selected = _connection(context.workspace.id, is_default=False)
    previous = _connection(context.workspace.id, is_default=True)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=selected),
        execute=AsyncMock(return_value=SimpleNamespace(scalars=lambda: [previous])),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    result = await update_storage_connection(
        selected.id,
        StorageConnectionUpdate(is_default=True),
        context,
        cast(AsyncSession, session),
    )

    assert selected.is_default is True
    assert previous.is_default is False
    assert selected.configuration_version == 3
    assert selected.health_status == "unknown"
    assert result["data"]["is_default"] is True
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_credential_rotation_requires_credential_use_permission() -> None:
    context = _context()
    selected = _connection(context.workspace.id, is_default=True)
    session = SimpleNamespace(scalar=AsyncMock(return_value=selected))

    with pytest.raises(HTTPException) as error:
        await update_storage_connection(
            selected.id,
            StorageConnectionUpdate(credential_id=uuid4()),
            context,
            cast(AsyncSession, session),
        )

    assert error.value.status_code == 403
    assert selected.configuration_version == 2
    assert session.scalar.await_count == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("reference_kind", ["object", "dataset_version"])
async def test_location_change_preserves_existing_references(reference_kind: str) -> None:
    context = _context()
    selected = _connection(context.workspace.id, is_default=True)
    existing_object = uuid4() if reference_kind == "object" else None
    existing_version = uuid4() if reference_kind == "dataset_version" else None
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[selected, existing_object, existing_version]),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await update_storage_connection(
            selected.id,
            StorageConnectionUpdate(bucket="different-bucket"),
            context,
            cast(AsyncSession, session),
        )

    assert error.value.status_code == 409
    assert selected.bucket == "private-bucket"
    assert selected.configuration_version == 2
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_location_change_succeeds_before_any_object_is_published() -> None:
    context = _context()
    selected = _connection(context.workspace.id, is_default=False)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[selected, None, None]),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    result = await update_storage_connection(
        selected.id,
        StorageConnectionUpdate(bucket="new-empty-bucket"),
        context,
        cast(AsyncSession, session),
    )

    assert result["data"]["bucket"] == "new-empty-bucket"
    assert selected.configuration_version == 3
    assert selected.health_status == "unknown"
    session.commit.assert_awaited_once()
