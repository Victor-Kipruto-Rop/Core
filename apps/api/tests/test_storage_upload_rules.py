import base64
import hashlib
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.storage import (
    StorageObjectUpload,
    create_storage_upload,
    download_storage_object,
    read_small_storage_object,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from platform_api.storage.providers import StorageSettings
from sqlalchemy.ext.asyncio import AsyncSession


def _context(permission: str) -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=uuid4(), status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset({permission}),
        correlation_id="test-request",
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("layer", ["silver", "gold", "quarantine", "exports", "temporary"])
async def test_direct_upload_cannot_publish_managed_layers(layer: str) -> None:
    context = _context("storage.connections.manage")
    session = SimpleNamespace(scalar=AsyncMock())

    with pytest.raises(HTTPException) as error:
        await create_storage_upload(
            StorageObjectUpload(
                connection_id=uuid4(),
                layer=layer,
                filename="probe.json",
                content_base64="e30=",
                idempotency_key=str(uuid4()),
            ),
            context,
            cast(AsyncSession, session),
        )

    assert error.value.status_code == 422
    session.scalar.assert_not_awaited()


@pytest.mark.asyncio
async def test_direct_upload_rejects_large_json_payload_before_database_access() -> None:
    context = _context("storage.connections.manage")
    session = SimpleNamespace(scalar=AsyncMock())
    content = b"x" * (5 * 1024 * 1024 + 1)
    with pytest.raises(HTTPException) as error:
        await create_storage_upload(
            StorageObjectUpload(
                connection_id=uuid4(),
                layer="documents",
                filename="large.bin",
                content_base64=base64.b64encode(content).decode("ascii"),
                idempotency_key=str(uuid4()),
            ),
            context,
            cast(AsyncSession, session),
        )
    assert error.value.status_code == 413
    session.scalar.assert_not_awaited()


@pytest.mark.asyncio
async def test_internal_minio_does_not_return_unreachable_signed_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = _context("storage.connections.read")
    object_id = uuid4()
    connection_id = uuid4()
    row = SimpleNamespace(
        id=object_id,
        connection_id=connection_id,
        object_key=f"workspaces/{context.workspace.id}/documents/{uuid4()}/file.txt",
    )
    connection = SimpleNamespace(
        id=connection_id,
        provider="minio",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="test-bucket",
        credential_id=None,
        read_enabled=True,
    )
    session = SimpleNamespace(scalar=AsyncMock(return_value=row))
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage._connection",
        AsyncMock(return_value=connection),
    )
    with pytest.raises(HTTPException) as error:
        await download_storage_object(object_id, context, cast(AsyncSession, session))
    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_private_small_download_checks_bytes_before_returning(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = _context("storage.connections.read")
    object_id = uuid4()
    content = b"private object"
    row = SimpleNamespace(
        id=object_id,
        connection_id=uuid4(),
        object_key=f"workspaces/{context.workspace.id}/documents/{uuid4()}/file.txt",
        byte_size=len(content),
        checksum_sha256=hashlib.sha256(content).hexdigest(),
        content_type="text/plain",
    )
    connection = SimpleNamespace(
        provider="minio",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="test-bucket",
        credential_id=None,
        read_enabled=True,
    )
    session = SimpleNamespace(scalar=AsyncMock(return_value=row))
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage._connection",
        AsyncMock(return_value=connection),
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_credential",
        AsyncMock(return_value={}),
    )

    def credentials(**_kwargs: object) -> StorageSettings:
        return StorageSettings("minio", "http://minio:9000", "us-east-1", "test-bucket", None, None)

    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_storage_credentials",
        credentials,
    )
    read_object = AsyncMock(return_value=(content, "text/plain", None))
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.read_storage_object",
        read_object,
    )
    response = await read_small_storage_object(object_id, context, cast(AsyncSession, session))
    data = cast(dict[str, object], response["data"])
    assert base64.b64decode(cast(str, data["content_base64"])) == content
    assert read_object.await_args is not None
    assert read_object.await_args.args[1:] == (row.object_key, 5 * 1024 * 1024)

    row.checksum_sha256 = "0" * 64
    with pytest.raises(HTTPException) as error:
        await read_small_storage_object(object_id, context, cast(AsyncSession, session))
    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_private_download_rejects_foreign_workspace_key() -> None:
    context = _context("storage.connections.read")
    row = SimpleNamespace(
        id=uuid4(),
        object_key=f"workspaces/{uuid4()}/documents/foreign.txt",
    )
    session = SimpleNamespace(scalar=AsyncMock(return_value=row))
    with pytest.raises(HTTPException) as error:
        await read_small_storage_object(row.id, context, cast(AsyncSession, session))
    assert error.value.status_code == 409
