"""Gold publication must persist an integrity checked manifest before commit."""

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.storage import publish_gold_dataset_version
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.dataset import DatasetVersion
from platform_api.storage.providers import StorageObjectResult


@pytest.mark.asyncio
@pytest.mark.parametrize("corrupt_manifest", [False, True])
async def test_gold_publication_commits_only_after_manifest_readback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, corrupt_manifest: bool
) -> None:
    workspace_id, dataset_id, source_id, connection_id = (uuid4() for _ in range(4))
    context = WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=SimpleNamespace(id=workspace_id, status="active"),
        membership=SimpleNamespace(user_id=uuid4()),
        role=SimpleNamespace(id=uuid4(), key="owner"),
        permissions=frozenset({"storage.connections.manage"}),
        correlation_id="gold-test",
    )
    source_key = "processing/source/silver.parquet"
    source_content = b"parquet-bytes-for-publication"
    source_path = tmp_path / source_key
    source_path.parent.mkdir(parents=True)
    source_path.write_bytes(source_content)
    dataset = SimpleNamespace(id=dataset_id, name="Orders", storage_uri=None)
    source = SimpleNamespace(
        id=source_id,
        storage_uri=source_key,
        version_number=1,
        schema_definition={"type": "record"},
        record_count=2,
    )
    connection = SimpleNamespace(
        id=connection_id,
        write_enabled=True,
        credential_id=None,
        provider="minio",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="test-bucket",
    )
    rows: list[object] = []
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[dataset, source, connection, 1]),
        add=rows.append,
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    objects: dict[str, bytes] = {}

    async def put_object(
        _settings: object, key: str, content: bytes, content_type: str
    ) -> StorageObjectResult:
        objects[key] = content
        return StorageObjectResult(
            object_key=key,
            content_type=content_type,
            byte_size=len(content),
            checksum_sha256=hashlib.sha256(content).hexdigest(),
            provider_etag=None,
        )

    async def read_object(_settings: object, key: str, max_bytes: int) -> tuple[bytes, str, None]:
        assert max_bytes == len(objects[key])
        content = objects[key]
        return (content + b"corrupt" if corrupt_manifest else content, "application/json", None)

    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.get_settings",
        lambda: SimpleNamespace(raw_storage_path=str(tmp_path)),
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_credential", AsyncMock(return_value={})
    )
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.storage.resolve_storage_credentials",
        lambda **_kwargs: object(),
    )
    monkeypatch.setattr("platform_api.api.v1.endpoints.storage.put_storage_object", put_object)
    monkeypatch.setattr("platform_api.api.v1.endpoints.storage.read_storage_object", read_object)

    if corrupt_manifest:
        with pytest.raises(HTTPException, match="Gold manifest verification failed") as error:
            await publish_gold_dataset_version(dataset_id, source_id, context, session)
        assert error.value.status_code == 503
        session.commit.assert_not_awaited()
        assert not rows
        return

    await publish_gold_dataset_version(dataset_id, source_id, context, session)
    version = next(row for row in rows if isinstance(row, DatasetVersion))
    manifest = json.loads(objects[version.manifest_reference])
    assert manifest["workspace_id"] == str(workspace_id)
    assert manifest["dataset_id"] == str(dataset_id)
    assert manifest["parent_version_id"] == str(source_id)
    assert manifest["objects"][0]["key"] == version.storage_uri
    assert manifest["objects"][0]["checksum_sha256"] == version.checksum
    assert version.checksum == hashlib.sha256(objects[version.storage_uri]).hexdigest()
    session.commit.assert_awaited_once()
