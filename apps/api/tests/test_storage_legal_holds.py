from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.storage import (
    StorageHoldCreate,
    StorageHoldRelease,
    delete_storage_object_record,
    place_storage_legal_hold,
    release_storage_legal_hold,
)
from platform_api.core.auth import ROLE_PERMISSIONS, Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.audit import AuditLog
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from platform_api.models.storage import StorageLegalHold
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession


def test_hold_permission_is_reserved_for_owner_and_administrator() -> None:
    for role in ("owner", "administrator"):
        assert "storage.holds.manage" in ROLE_PERMISSIONS[role]
    for role in ("data_engineer", "analyst", "ai_developer", "viewer"):
        assert "storage.holds.manage" not in ROLE_PERMISSIONS[role]


def test_hold_reasons_cannot_be_whitespace() -> None:
    with pytest.raises(ValidationError):
        StorageHoldCreate(reason="          ")
    with pytest.raises(ValidationError):
        StorageHoldRelease(reason="          ")


@pytest.mark.asyncio
async def test_active_hold_blocks_provider_deletion() -> None:
    workspace_id = uuid4()
    context = WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="data_engineer")),
        permissions=frozenset({"storage.connections.manage"}),
        correlation_id="test-request",
    )
    object_id = uuid4()
    row = SimpleNamespace(
        id=object_id,
        object_key=f"workspaces/{workspace_id}/documents/{uuid4()}/file.txt",
        dataset_id=None,
        dataset_version_id=None,
    )
    session = SimpleNamespace(scalar=AsyncMock(side_effect=[row, uuid4()]))

    with pytest.raises(HTTPException) as error:
        await delete_storage_object_record(object_id, context, cast(AsyncSession, session))

    assert error.value.status_code == 409
    assert "hold" in str(error.value.detail).lower()
    assert session.scalar.await_count == 2


@pytest.mark.asyncio
async def test_placing_hold_records_reason_and_audit_event() -> None:
    workspace_id = uuid4()
    object_id = uuid4()
    context = WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset({"storage.holds.manage"}),
        correlation_id="test-request",
    )
    row = SimpleNamespace(
        id=object_id,
        object_key=f"workspaces/{workspace_id}/documents/{uuid4()}/file.txt",
    )
    added: list[object] = []

    async def flush() -> None:
        hold = cast(StorageLegalHold, added[0])
        hold.id = uuid4()
        hold.created_at = datetime.now(UTC)

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=row),
        add=added.append,
        flush=flush,
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    response = await place_storage_legal_hold(
        object_id,
        StorageHoldCreate(reason="  Preserve for review  "),
        context,
        cast(AsyncSession, session),
    )
    data = cast(dict[str, object], response["data"])
    assert data["reason"] == "Preserve for review"
    assert data["status"] == "active"
    assert any(
        isinstance(item, AuditLog) and item.action == "storage.legal_hold.placed" for item in added
    )
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_release_requires_active_hold_and_records_audit_event() -> None:
    workspace_id = uuid4()
    context = WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="administrator")),
        permissions=frozenset({"storage.holds.manage"}),
        correlation_id="test-request",
    )
    hold = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        object_id=uuid4(),
        status="active",
        reason="Preserve for review",
        created_at=datetime.now(UTC),
        release_reason=None,
        released_at=None,
        released_by=None,
    )
    added: list[object] = []
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=hold),
        add=added.append,
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    await release_storage_legal_hold(
        hold.id,
        StorageHoldRelease(reason="  Review is complete  "),
        context,
        cast(AsyncSession, session),
    )
    assert hold.status == "released"
    assert hold.release_reason == "Review is complete"
    assert any(
        isinstance(item, AuditLog) and item.action == "storage.legal_hold.released"
        for item in added
    )
