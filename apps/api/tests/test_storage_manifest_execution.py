from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import platform_api.storage.manifests as manifests
import pytest
from platform_api.storage.manifests import verify_manifest_ids
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_manifest_verification_uses_recorded_storage_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    manifest_id = uuid4()
    manifest = SimpleNamespace(
        id=manifest_id,
        workspace_id=workspace_id,
        storage_backend="s3",
        object_key=f"workspaces/{workspace_id}/bronze/object.json",
        checksum_sha256="a" * 64,
    )
    session = cast(AsyncSession, SimpleNamespace(get=AsyncMock(return_value=manifest)))
    verify = AsyncMock(return_value=True)

    def select_store(backend: str | None = None) -> SimpleNamespace:
        assert backend == "s3"
        return SimpleNamespace(verify=verify)

    monkeypatch.setattr(manifests, "get_raw_object_store", select_store)

    result = await verify_manifest_ids(session, workspace_id, [str(manifest_id)])

    assert result == {"verified_manifest_ids": [str(manifest_id)], "verified_count": 1}
    verify.assert_awaited_once_with(manifest.object_key, manifest.checksum_sha256)


@pytest.mark.asyncio
async def test_manifest_verification_rejects_cross_workspace_object(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    manifest_id = uuid4()
    manifest = SimpleNamespace(workspace_id=uuid4())
    session = cast(AsyncSession, SimpleNamespace(get=AsyncMock(return_value=manifest)))

    def select_store(backend: str | None = None) -> None:
        pytest.fail("Cross-workspace manifest must not access an object store")

    monkeypatch.setattr(manifests, "get_raw_object_store", select_store)

    with pytest.raises(RuntimeError, match="not available in this workspace"):
        await verify_manifest_ids(session, workspace_id, [str(manifest_id)])
