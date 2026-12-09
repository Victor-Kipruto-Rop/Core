"""Exercise the Phase 08 raw-object adapter against an isolated local MinIO bucket."""

import asyncio
import os
from typing import Protocol, cast
from urllib.parse import urlsplit
from uuid import uuid4

import boto3
import pytest
from platform_api.connectors.storage import S3RawObjectStore
from platform_api.storage.providers import (
    StorageConnectionError,
    StorageSettings,
    open_storage_object_stream,
    probe_storage_bucket,
    read_storage_object,
)

pytestmark = pytest.mark.integration


class _S3TestClient(Protocol):
    def create_bucket(self, **kwargs: str) -> object: ...

    def delete_object(self, **kwargs: str) -> object: ...

    def delete_bucket(self, **kwargs: str) -> object: ...

    def close(self) -> None: ...


@pytest.mark.asyncio
async def test_raw_s3_store_live_roundtrip() -> None:
    endpoint = os.getenv("S3_ENDPOINT_URL", "http://127.0.0.1:9000")
    if os.getenv("APP_ENV", "development") not in {"development", "testing"}:
        pytest.fail("MinIO integration requires a development or testing environment")
    if urlsplit(endpoint).hostname not in {"localhost", "127.0.0.1", "minio"}:
        pytest.fail("MinIO integration refuses a non-local endpoint")
    bucket = f"phase08-test-{uuid4().hex}"
    key = f"workspaces/{uuid4()}/bronze/{uuid4()}/{uuid4()}/probe.json"
    payload = b'{"phase":"08","probe":true}'

    client = cast(
        _S3TestClient,
        boto3.client(  # pyright: ignore[reportUnknownMemberType] -- generated boto3 methods
            "s3",
            endpoint_url=endpoint,
            region_name=os.getenv("S3_REGION", "us-east-1"),
            aws_access_key_id=os.getenv("S3_ACCESS_KEY", "data-platform"),
            aws_secret_access_key=os.getenv("S3_SECRET_KEY", "development-only"),
        ),
    )
    created = False
    object_created = False
    try:
        try:
            await asyncio.to_thread(client.create_bucket, Bucket=bucket)
            created = True
        except Exception as exc:
            if os.getenv("REQUIRE_INFRASTRUCTURE") == "1":
                pytest.fail(f"MinIO unavailable: {type(exc).__name__}")
            pytest.skip(f"MinIO unavailable: {type(exc).__name__}")

        await probe_storage_bucket(
            StorageSettings(
                provider="minio",
                endpoint=endpoint,
                region=os.getenv("S3_REGION", "us-east-1"),
                bucket=bucket,
                access_key_id=os.getenv("S3_ACCESS_KEY", "data-platform"),
                secret_access_key=os.getenv("S3_SECRET_KEY", "development-only"),
            )
        )

        store = S3RawObjectStore(bucket=bucket)
        object_created = True
        stored = await store.put(key, payload)
        assert stored.byte_size == len(payload)
        assert stored.storage_backend == "s3"
        assert await store.verify(key, stored.checksum_sha256)
        assert not await store.verify(key, "0" * 64)
        settings = StorageSettings(
            provider="minio",
            endpoint=endpoint,
            region=os.getenv("S3_REGION", "us-east-1"),
            bucket=bucket,
            access_key_id=os.getenv("S3_ACCESS_KEY", "data-platform"),
            secret_access_key=os.getenv("S3_SECRET_KEY", "development-only"),
        )
        downloaded, content_type, _etag = await read_storage_object(settings, key, len(payload))
        assert downloaded == payload
        assert content_type == "application/json"
        with pytest.raises(StorageConnectionError, match="size limit"):
            await read_storage_object(settings, key, len(payload) - 1)
        with pytest.raises(StorageConnectionError):
            await open_storage_object_stream(settings, key, len(payload), "0" * 64)
        stream = await open_storage_object_stream(
            settings, key, len(payload), stored.checksum_sha256
        )
        assert b"".join([chunk async for chunk in stream]) == payload
    finally:
        if object_created:
            await asyncio.to_thread(client.delete_object, Bucket=bucket, Key=key)
        if created:
            await asyncio.to_thread(client.delete_bucket, Bucket=bucket)
        client.close()
