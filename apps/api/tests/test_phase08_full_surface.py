from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.storage import (
    RetentionPolicyCreate,
    StorageExportCreate,
    activate_retention_policy,
    create_reconciliation_run,
    create_retention_policy,
    create_storage_export,
    execute_retention_policy,
    preview_retention_policy,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.ext.asyncio import AsyncSession


def context() -> WorkspaceContext:
    workspace_id = uuid4()
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset(
            {
                "storage.connections.manage",
                "storage.connections.read",
                "datasets.read",
            }
        ),
        correlation_id="test-request",
    )


@pytest.mark.asyncio
async def test_create_retention_policy_persists_workspace_state() -> None:
    ctx = context()
    session = SimpleNamespace(add=Mock(), commit=AsyncMock(), refresh=AsyncMock())
    response = await create_retention_policy(
        RetentionPolicyCreate(
            name="Gold 30 days",
            storage_layer="gold",
            retention_days=30,
        ),
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["storage_layer"] == "gold"
    assert response["data"]["retention_days"] == 30
    assert session.add.call_count == 1
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_preview_retention_policy_counts_only_matching_objects() -> None:
    ctx = context()
    policy = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        storage_layer="gold",
        retention_days=30,
        previewed_at=None,
    )
    rows = [
        SimpleNamespace(byte_size=10),
        SimpleNamespace(byte_size=15),
    ]
    execute_result = SimpleNamespace(scalars=lambda: rows)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=policy),
        execute=AsyncMock(return_value=execute_result),
        commit=AsyncMock(),
    )
    response = await preview_retention_policy(
        policy.id,
        ctx,
        cast(AsyncSession, session),
    )
    data = response["data"]
    assert data["affected_object_count"] == 2
    assert data["affected_bytes"] == 25
    assert policy.previewed_at is not None


@pytest.mark.asyncio
async def test_activate_retention_policy_records_activation() -> None:
    ctx = context()
    policy = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        status="draft",
        activated_at=None,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=policy),
        commit=AsyncMock(),
    )
    response = await activate_retention_policy(
        policy.id,
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["status"] == "active"
    assert policy.activated_at is not None


@pytest.mark.asyncio
async def test_execute_retention_policy_dry_run_preserves_held_and_referenced_objects() -> None:
    ctx = context()
    policy = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        storage_layer="gold",
        retention_days=30,
        status="active",
    )
    held = SimpleNamespace(
        id=uuid4(),
        created_at=datetime.now(UTC),
        dataset_id=None,
        dataset_version_id=None,
        object_key="workspaces/workspace/gold/held.bin",
    )
    referenced = SimpleNamespace(
        id=uuid4(),
        created_at=datetime.now(UTC),
        dataset_id=uuid4(),
        dataset_version_id=uuid4(),
        object_key="workspaces/workspace/gold/referenced.bin",
    )
    execute_result = SimpleNamespace(scalars=lambda: [held, referenced])
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[policy, uuid4(), None]),
        execute=AsyncMock(return_value=execute_result),
        commit=AsyncMock(),
    )
    response = await execute_retention_policy(
        policy.id,
        True,
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["dry_run"] is True
    assert response["data"]["eligible_count"] == 0
    assert len(response["data"]["retained"]) == 2


@pytest.mark.asyncio
async def test_reconciliation_run_reports_metadata_discrepancies() -> None:
    ctx = context()
    objects = [
        SimpleNamespace(
            id=uuid4(),
            status="committed",
            checksum_sha256="a" * 64,
            connection_id=uuid4(),
            object_key="workspaces/workspace/gold/file.bin",
            byte_size=10,
        ),
        SimpleNamespace(id=uuid4(), status="pending", checksum_sha256="bad"),
    ]
    execute_result = SimpleNamespace(scalars=lambda: objects)
    session = SimpleNamespace(
        add=Mock(),
        flush=AsyncMock(),
        execute=AsyncMock(return_value=execute_result),
        commit=AsyncMock(),
        refresh=AsyncMock(),
        scalar=AsyncMock(return_value=None),
    )
    response = await create_reconciliation_run(
        ctx,
        True,
        cast(AsyncSession, session),
    )
    assert response["data"]["status"] == "completed"
    assert response["data"]["dry_run"] is True
    assert response["data"]["discrepancy_count"] == 2


@pytest.mark.asyncio
async def test_export_rejects_dataset_outside_workspace() -> None:
    ctx = context()
    session = SimpleNamespace(scalar=AsyncMock(return_value=None))
    with pytest.raises(HTTPException) as error:
        await create_storage_export(
            StorageExportCreate(
                name="Customer export",
                dataset_id=uuid4(),
                format="jsonl",
            ),
            ctx,
            cast(AsyncSession, session),
        )
    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_storage_export_jsonl_writes_provider_object(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = context()
    dataset = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        name="Customers",
        schema_definition={"type": "record"},
    )
    version = SimpleNamespace(
        id=uuid4(),
        dataset_id=dataset.id,
        workspace_id=ctx.workspace.id,
        storage_uri=None,
        schema_definition={"type": "record"},
    )
    connection_id = uuid4()
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[dataset, version, connection_id]),
        add=Mock(),
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage._connection",
        AsyncMock(
            return_value=SimpleNamespace(
                id=connection_id,
                provider="minio",
                endpoint="http://minio:9000",
                region="us-east-1",
                bucket="test-bucket",
                credential_id=None,
                write_enabled=True,
            )
        ),
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_credential",
        AsyncMock(return_value={}),
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_storage_credentials",
        lambda **_kwargs: SimpleNamespace(
            provider="minio",
            endpoint="http://minio:9000",
            region="us-east-1",
            bucket="test-bucket",
            access_key_id=None,
            secret_access_key=None,
            session_token=None,
        ),
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.put_storage_object",
        AsyncMock(),
    )

    from platform_api.api.v1.endpoints.storage import (
        StorageExportCreate,
        create_storage_export,
    )

    response = await create_storage_export(
        StorageExportCreate(
            name="Customer export",
            dataset_id=dataset.id,
            dataset_version_id=version.id,
            format="jsonl",
        ),
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["status"] == "completed"
    assert response["data"]["format"] == "jsonl"
