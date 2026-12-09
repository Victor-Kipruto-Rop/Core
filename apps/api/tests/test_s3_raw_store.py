from io import BytesIO
from types import SimpleNamespace
from typing import cast

import pytest
from platform_api.connectors.base import ConnectorError
from platform_api.connectors.storage import S3RawObjectStore
from pydantic import SecretStr


class RecordingS3Client:
    def __init__(self) -> None:
        self.put_request: dict[str, object] | None = None
        self.closed = False
        self.correct_metadata = True
        self.correct_body = True

    def put_object(self, **kwargs: object) -> None:
        self.put_request = kwargs

    def head_object(self, **kwargs: object) -> dict[str, object]:
        assert kwargs["Bucket"] == "fixture-bucket"
        assert self.put_request is not None
        metadata = self.put_request["Metadata"]
        assert isinstance(metadata, dict)
        checksum = cast(dict[str, str], metadata)["sha256"] if self.correct_metadata else "wrong"
        body = self.put_request["Body"]
        assert isinstance(body, bytes)
        return {"ContentLength": len(body), "Metadata": {"sha256": checksum}}

    def get_object(self, **kwargs: object) -> dict[str, object]:
        assert kwargs["Bucket"] == "fixture-bucket"
        assert self.put_request is not None
        body = self.put_request["Body"]
        assert isinstance(body, bytes)
        return {"Body": BytesIO(body if self.correct_body else b"corrupted")}

    def close(self) -> None:
        self.closed = True


@pytest.fixture
def configured_store(monkeypatch: pytest.MonkeyPatch) -> RecordingS3Client:
    import platform_api.connectors.storage as storage

    client = RecordingS3Client()
    monkeypatch.setattr(
        storage,
        "get_settings",
        lambda: SimpleNamespace(
            s3_bucket="fixture-bucket",
            s3_endpoint_url="http://minio:9000",
            s3_region="us-east-1",
            s3_access_key=SecretStr("fixture-access"),
            s3_secret_key=SecretStr("fixture-secret"),
        ),
    )

    def fake_client(*_args: object, **_kwargs: object) -> RecordingS3Client:
        return client

    monkeypatch.setattr(storage.boto3, "client", fake_client)
    return client


@pytest.mark.asyncio
async def test_s3_raw_store_verifies_written_object(
    configured_store: RecordingS3Client,
) -> None:
    store = S3RawObjectStore()
    result = await store.put("workspaces/fixture/bronze/batch.json", b"payload")

    assert result.storage_backend == "s3"
    assert result.byte_size == 7
    assert result.checksum_sha256 == (
        "239f59ed55e737c77147cf55ad0c1b030b6d7ee748a7426952f9b852d5a935e5"
    )
    assert configured_store.put_request is not None
    assert configured_store.put_request["Key"] == result.object_key
    assert configured_store.closed
    assert await store.verify(result.object_key, result.checksum_sha256)


@pytest.mark.asyncio
async def test_s3_raw_store_rejects_integrity_mismatch(
    configured_store: RecordingS3Client,
) -> None:
    configured_store.correct_metadata = False

    with pytest.raises(ConnectorError) as error:
        await S3RawObjectStore().put("workspaces/fixture/bronze/batch.json", b"payload")

    assert error.value.code == "RAW_OBJECT_INTEGRITY_FAILED"
    assert configured_store.closed


@pytest.mark.asyncio
async def test_s3_raw_store_detects_corrupted_object_bytes(
    configured_store: RecordingS3Client,
) -> None:
    configured_store.correct_body = False

    with pytest.raises(ConnectorError) as error:
        await S3RawObjectStore().put("workspaces/fixture/bronze/batch.json", b"payload")

    assert error.value.code == "RAW_OBJECT_INTEGRITY_FAILED"
    assert configured_store.closed


@pytest.mark.asyncio
async def test_s3_raw_store_verification_detects_corruption(
    configured_store: RecordingS3Client,
) -> None:
    store = S3RawObjectStore()
    result = await store.put("workspaces/fixture/bronze/batch.json", b"payload")
    configured_store.correct_body = False

    assert not await store.verify(result.object_key, result.checksum_sha256)


@pytest.mark.asyncio
async def test_s3_raw_store_refuses_unscoped_key(
    configured_store: RecordingS3Client,
) -> None:
    with pytest.raises(ConnectorError) as error:
        await S3RawObjectStore().put("../other-workspace/object", b"payload")

    assert error.value.code == "UNSAFE_OBJECT_KEY"
    assert configured_store.put_request is None
