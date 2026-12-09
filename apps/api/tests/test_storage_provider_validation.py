import hashlib
from io import BytesIO

import pytest
from platform_api.storage.providers import (
    StorageConfigurationError,
    StorageConnectionError,
    StorageSettings,
    delete_storage_object,
    put_storage_object,
    read_storage_object,
    resolve_storage_credentials,
    verify_storage_object,
)


def test_r2_requires_account_endpoint_and_scoped_keys() -> None:
    with pytest.raises(StorageConfigurationError):
        resolve_storage_credentials(
            provider="cloudflare_r2",
            endpoint="https://example.test",
            region=None,
            bucket="test-bucket",
            credential={"access_key_id": "test", "secret_access_key": "test"},
        )
    with pytest.raises(StorageConfigurationError):
        resolve_storage_credentials(
            provider="cloudflare_r2",
            endpoint="https://account.r2.cloudflarestorage.com",
            region=None,
            bucket="test-bucket",
            credential={},
        )


def test_aws_s3_refuses_custom_endpoint_and_allows_workload_identity() -> None:
    with pytest.raises(StorageConfigurationError):
        resolve_storage_credentials(
            provider="aws_s3",
            endpoint="https://example.test",
            region="us-east-1",
            bucket="test-bucket",
            credential={},
        )
    settings = resolve_storage_credentials(
        provider="aws_s3",
        endpoint=None,
        region="us-east-1",
        bucket="test-bucket",
        credential={},
    )
    assert settings.access_key_id is None
    assert settings.secret_access_key is None


def test_remote_minio_requires_https() -> None:
    with pytest.raises(StorageConfigurationError):
        resolve_storage_credentials(
            provider="minio",
            endpoint="http://remote.example.test:9000",
            region="us-east-1",
            bucket="test-bucket",
            credential={"access_key_id": "test", "secret_access_key": "test"},
        )


def test_storage_keys_must_be_supplied_as_a_pair() -> None:
    with pytest.raises(StorageConfigurationError):
        resolve_storage_credentials(
            provider="aws_s3",
            endpoint=None,
            region="us-east-1",
            bucket="test-bucket",
            credential={"access_key_id": "test"},
        )


class RecordingStorageClient:
    def __init__(self) -> None:
        self.body: bytes = b""
        self.deleted = False

    def put_object(self, **kwargs: object) -> dict[str, object]:
        body = kwargs["Body"]
        assert isinstance(body, bytes)
        self.body = body
        return {"ETag": '"fixture-etag"'}

    def head_object(self, **kwargs: object) -> dict[str, object]:
        return {
            "ContentLength": len(self.body),
            "Metadata": {"sha256": hashlib.sha256(self.body).hexdigest()},
        }

    def get_object(self, **kwargs: object) -> dict[str, object]:
        return {
            "Body": BytesIO(self.body),
            "ContentType": "text/plain",
            "ETag": '"fixture-etag"',
        }

    def delete_object(self, **kwargs: object) -> dict[str, object]:
        self.deleted = True
        return {}

    def close(self) -> None:
        pass


@pytest.mark.asyncio
@pytest.mark.parametrize("byte_count", [1, 27, 1024])
async def test_provider_object_put_read_delete_round_trip(
    monkeypatch: pytest.MonkeyPatch,
    byte_count: int,
) -> None:
    import platform_api.storage.providers as providers

    client = RecordingStorageClient()
    monkeypatch.setattr(providers, "_object_client", lambda _settings: client)
    settings = StorageSettings(
        "minio",
        "http://minio:9000",
        "us-east-1",
        "test-bucket",
        "fixture",
        "fixture",
    )
    content = b"x" * byte_count
    written = await put_storage_object(
        settings,
        "workspaces/workspace/documents/file.bin",
        content,
        "application/octet-stream",
    )
    assert written.byte_size == byte_count
    assert written.checksum_sha256 == hashlib.sha256(content).hexdigest()
    read, content_type, etag = await read_storage_object(
        settings,
        "workspaces/workspace/documents/file.bin",
        byte_count + 10,
    )
    assert read == content
    assert content_type == "text/plain"
    assert etag == "fixture-etag"
    await delete_storage_object(
        settings,
        "workspaces/workspace/documents/file.bin",
    )
    assert client.deleted


@pytest.mark.asyncio
async def test_provider_object_integrity_verification(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import platform_api.storage.providers as providers

    client = RecordingStorageClient()
    client.body = b"payload"
    monkeypatch.setattr(providers, "_object_client", lambda _settings: client)
    settings = StorageSettings(
        "minio",
        "http://minio:9000",
        "us-east-1",
        "test-bucket",
        "fixture",
        "fixture",
    )
    await verify_storage_object(
        settings,
        "workspaces/workspace/documents/file.bin",
        len(client.body),
        hashlib.sha256(client.body).hexdigest(),
    )


@pytest.mark.asyncio
async def test_provider_object_integrity_mismatch_is_reported(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import platform_api.storage.providers as providers

    client = RecordingStorageClient()
    client.body = b"payload"
    monkeypatch.setattr(providers, "_object_client", lambda _settings: client)
    settings = StorageSettings(
        "minio",
        "http://minio:9000",
        "us-east-1",
        "test-bucket",
        "fixture",
        "fixture",
    )
    with pytest.raises(StorageConnectionError, match="integrity"):
        await verify_storage_object(
            settings,
            "workspaces/workspace/documents/file.bin",
            len(client.body),
            "0" * 64,
        )


@pytest.mark.asyncio
async def test_provider_object_integrity_rejects_invalid_key() -> None:
    settings = StorageSettings(
        "minio",
        "http://minio:9000",
        "us-east-1",
        "test-bucket",
        "fixture",
        "fixture",
    )
    with pytest.raises(StorageConfigurationError, match="workspace-scoped"):
        await verify_storage_object(
            settings,
            "documents/file.bin",
            7,
            "a" * 64,
        )
