"""Validated S3 connection settings and bounded live bucket probes."""

from __future__ import annotations

import asyncio
import hashlib
from collections.abc import AsyncIterator, Mapping
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Literal, Protocol, cast
from urllib.parse import urlsplit

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from platform_shared import get_settings

ProviderKey = Literal["minio", "aws_s3", "cloudflare_r2"]

_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="core-storage-probe")


class StorageConfigurationError(ValueError):
    pass


class StorageConnectionError(RuntimeError):
    pass


class _BucketClient(Protocol):
    def head_bucket(self, **kwargs: str) -> object: ...

    def close(self) -> None: ...


@dataclass(frozen=True)
class StorageSettings:
    provider: ProviderKey
    endpoint: str | None
    region: str | None
    bucket: str
    access_key_id: str | None
    secret_access_key: str | None
    session_token: str | None = None


@dataclass(frozen=True)
class StorageObjectResult:
    object_key: str
    content_type: str
    byte_size: int
    checksum_sha256: str
    provider_etag: str | None = None


class StorageObjectClient(Protocol):
    def put_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def get_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def head_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def delete_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def list_objects_v2(self, **kwargs: object) -> Mapping[str, object]: ...

    def generate_presigned_url(self, *args: object, **kwargs: object) -> str: ...

    def create_multipart_upload(self, **kwargs: object) -> Mapping[str, object]: ...

    def upload_part(self, **kwargs: object) -> Mapping[str, object]: ...

    def complete_multipart_upload(self, **kwargs: object) -> Mapping[str, object]: ...

    def abort_multipart_upload(self, **kwargs: object) -> Mapping[str, object]: ...

    def close(self) -> None: ...


class StorageObjectBody(Protocol):
    def read(self, amount: int) -> bytes: ...

    def close(self) -> None: ...


def resolve_storage_credentials(
    *,
    provider: ProviderKey,
    endpoint: str | None,
    region: str | None,
    bucket: str,
    credential: dict[str, object],
    require_credentials: bool = True,
) -> StorageSettings:
    """Reject unsafe endpoint and incomplete secret combinations before an SDK call."""
    if not bucket or len(bucket) > 255 or "/" in bucket or ".." in bucket:
        raise StorageConfigurationError("Invalid storage bucket name")
    if provider == "aws_s3":
        if endpoint:
            raise StorageConfigurationError("AWS S3 uses its regional service endpoint")
        if not region:
            raise StorageConfigurationError("AWS S3 requires a region")
    elif provider == "cloudflare_r2":
        parsed = urlsplit(endpoint or "")
        hostname = parsed.hostname or ""
        if (
            parsed.scheme != "https"
            or not hostname.endswith(".r2.cloudflarestorage.com")
            or hostname == ".r2.cloudflarestorage.com"
            or parsed.username
            or parsed.password
            or parsed.port
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
        ):
            raise StorageConfigurationError("Invalid Cloudflare R2 account endpoint")
    else:
        parsed = urlsplit(endpoint or "")
        if not parsed.hostname or parsed.scheme not in {"http", "https"}:
            raise StorageConfigurationError("MinIO requires an HTTP or HTTPS endpoint")
        if parsed.scheme == "http" and parsed.hostname not in {
            "localhost",
            "127.0.0.1",
            "minio",
        }:
            raise StorageConfigurationError("Remote MinIO endpoints require HTTPS")
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise StorageConfigurationError("Invalid MinIO endpoint")

    access_key = credential.get("access_key_id") or credential.get("access_key")
    secret_key = credential.get("secret_access_key") or credential.get("secret_key")
    token = credential.get("session_token")
    if (access_key is None) != (secret_key is None):
        raise StorageConfigurationError("Storage access and secret keys must be supplied together")
    if provider == "cloudflare_r2" and require_credentials and (not access_key or not secret_key):
        raise StorageConfigurationError("Cloudflare R2 requires a scoped credential")
    if provider == "minio" and not access_key and not secret_key:
        settings = get_settings()
        access_key = settings.s3_access_key.get_secret_value()
        secret_key = settings.s3_secret_key.get_secret_value()
    for value in (access_key, secret_key, token):
        if value is not None and (not isinstance(value, str) or not value):
            raise StorageConfigurationError("Invalid storage credential format")
    return StorageSettings(
        provider=provider,
        endpoint=endpoint,
        region=region or "auto" if provider == "cloudflare_r2" else region,
        bucket=bucket,
        access_key_id=cast(str | None, access_key),
        secret_access_key=cast(str | None, secret_key),
        session_token=cast(str | None, token),
    )


async def probe_storage_bucket(settings: StorageSettings) -> None:
    """Check existing bucket access without creating resources or blocking the event loop."""
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(_executor, _probe_sync, settings)


def _probe_sync(settings: StorageSettings) -> None:
    client = cast(
        _BucketClient,
        boto3.client(  # pyright: ignore[reportUnknownMemberType] -- generated boto3 client
            "s3",
            endpoint_url=settings.endpoint,
            region_name=settings.region,
            aws_access_key_id=settings.access_key_id,
            aws_secret_access_key=settings.secret_access_key,
            aws_session_token=settings.session_token,
            config=Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 2}),
        ),
    )
    try:
        client.head_bucket(Bucket=settings.bucket)
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("The storage bucket could not be accessed") from exc
    finally:
        client.close()


def _object_client(settings: StorageSettings) -> StorageObjectClient:
    return cast(
        StorageObjectClient,
        boto3.client(  # pyright: ignore[reportUnknownMemberType]
            "s3",
            endpoint_url=settings.endpoint,
            region_name=settings.region,
            aws_access_key_id=settings.access_key_id,
            aws_secret_access_key=settings.secret_access_key,
            aws_session_token=settings.session_token,
            config=Config(connect_timeout=5, read_timeout=60, retries={"max_attempts": 3}),
        ),
    )


def _put_object_sync(
    settings: StorageSettings,
    key: str,
    content: bytes,
    content_type: str,
) -> StorageObjectResult:
    client = _object_client(settings)
    checksum = hashlib.sha256(content).hexdigest()
    try:
        response = client.put_object(
            Bucket=settings.bucket,
            Key=key,
            Body=content,
            ContentType=content_type,
            Metadata={"sha256": checksum},
        )
        head = client.head_object(Bucket=settings.bucket, Key=key)
        metadata = head.get("Metadata")
        stored_checksum = (
            cast(Mapping[str, object], metadata).get("sha256")
            if isinstance(metadata, Mapping)
            else None
        )
        if head.get("ContentLength") != len(content) or stored_checksum != checksum:
            raise StorageConnectionError("Stored object failed integrity verification")
        etag = response.get("ETag")
        return StorageObjectResult(
            object_key=key,
            content_type=content_type,
            byte_size=len(content),
            checksum_sha256=checksum,
            provider_etag=str(etag).strip('"') if isinstance(etag, str) else None,
        )
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("The object could not be written") from exc
    finally:
        client.close()


async def put_storage_object(
    settings: StorageSettings,
    key: str,
    content: bytes,
    content_type: str = "application/octet-stream",
) -> StorageObjectResult:
    if not key.startswith("workspaces/") or ".." in key.split("/"):
        raise StorageConfigurationError("Object key must be workspace-scoped")
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        _executor,
        _put_object_sync,
        settings,
        key,
        content,
        content_type,
    )


def _read_object_sync(
    settings: StorageSettings,
    key: str,
    max_bytes: int,
) -> tuple[bytes, str, str | None]:
    client = _object_client(settings)
    try:
        response = client.get_object(Bucket=settings.bucket, Key=key)
        content_length = response.get("ContentLength")
        if isinstance(content_length, int) and content_length > max_bytes:
            raise StorageConnectionError("Object exceeds the download size limit")
        body = cast(StorageObjectBody, response["Body"])
        try:
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = body.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise StorageConnectionError("Object exceeds the download size limit")
                chunks.append(chunk)
            content_type = response.get("ContentType")
            etag = response.get("ETag")
            return (
                b"".join(chunks),
                str(content_type) if isinstance(content_type, str) else "application/octet-stream",
                str(etag).strip('"') if isinstance(etag, str) else None,
            )
        finally:
            body.close()
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("The object could not be read") from exc
    finally:
        client.close()


async def read_storage_object(
    settings: StorageSettings,
    key: str,
    max_bytes: int,
) -> tuple[bytes, str, str | None]:
    if not key.startswith("workspaces/") or ".." in key.split("/"):
        raise StorageConfigurationError("Object key must be workspace-scoped")
    if max_bytes < 1:
        raise StorageConfigurationError("Download size limit must be positive")
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_executor, _read_object_sync, settings, key, max_bytes)


def _open_verified_stream_sync(
    settings: StorageSettings,
    key: str,
    expected_size: int,
    expected_sha256: str,
) -> tuple[StorageObjectClient, StorageObjectBody]:
    client = _object_client(settings)
    try:
        response = client.get_object(Bucket=settings.bucket, Key=key)
        body = cast(StorageObjectBody, response["Body"])
        metadata = response.get("Metadata")
        stored_sha256 = (
            cast(Mapping[str, object], metadata).get("sha256")
            if isinstance(metadata, Mapping)
            else None
        )
        if response.get("ContentLength") != expected_size or stored_sha256 != expected_sha256:
            body.close()
            raise StorageConnectionError("Stored object failed integrity verification")
        return client, body
    except (BotoCoreError, ClientError) as exc:
        client.close()
        raise StorageConnectionError("Storage object could not be opened") from exc
    except Exception:
        client.close()
        raise


async def open_storage_object_stream(
    settings: StorageSettings,
    key: str,
    expected_size: int,
    expected_sha256: str,
) -> AsyncIterator[bytes]:
    """Open a bounded-memory stream after validating the stored object metadata."""
    if not key.startswith("workspaces/") or ".." in key.split("/"):
        raise StorageConfigurationError("Object key must be workspace-scoped")
    if expected_size < 0 or len(expected_sha256) != 64:
        raise StorageConfigurationError("Invalid expected object integrity metadata")
    client, body = await asyncio.to_thread(
        _open_verified_stream_sync, settings, key, expected_size, expected_sha256
    )

    async def chunks() -> AsyncIterator[bytes]:
        try:
            while chunk := await asyncio.to_thread(body.read, 1024 * 1024):
                yield chunk
        finally:
            await asyncio.to_thread(body.close)
            client.close()

    return chunks()


def _delete_object_sync(settings: StorageSettings, key: str) -> None:
    client = _object_client(settings)
    try:
        client.delete_object(Bucket=settings.bucket, Key=key)
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("The object could not be deleted") from exc
    finally:
        client.close()


async def delete_storage_object(settings: StorageSettings, key: str) -> None:
    if not key.startswith("workspaces/") or ".." in key.split("/"):
        raise StorageConfigurationError("Object key must be workspace-scoped")
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(_executor, _delete_object_sync, settings, key)


def _verify_object_sync(
    settings: StorageSettings,
    key: str,
    expected_size: int,
    expected_sha256: str,
) -> None:
    client = _object_client(settings)
    try:
        head = client.head_object(Bucket=settings.bucket, Key=key)
        metadata = head.get("Metadata")
        stored_sha256 = (
            cast(Mapping[str, object], metadata).get("sha256")
            if isinstance(metadata, Mapping)
            else None
        )
        if head.get("ContentLength") != expected_size or stored_sha256 != expected_sha256:
            raise StorageConnectionError("Stored object failed integrity verification")
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("The stored object could not be verified") from exc
    finally:
        client.close()


async def verify_storage_object(
    settings: StorageSettings,
    key: str,
    expected_size: int,
    expected_sha256: str,
) -> None:
    if not key.startswith("workspaces/") or ".." in key.split("/"):
        raise StorageConfigurationError("Object key must be workspace-scoped")
    if expected_size < 0 or len(expected_sha256) != 64:
        raise StorageConfigurationError("Invalid object integrity metadata")
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(
        _executor,
        _verify_object_sync,
        settings,
        key,
        expected_size,
        expected_sha256,
    )


def _download_url_sync(
    settings: StorageSettings,
    key: str,
    expires_seconds: int,
) -> str:
    client = _object_client(settings)
    try:
        return client.generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.bucket, "Key": key},
            ExpiresIn=expires_seconds,
        )
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("A secure download URL could not be generated") from exc
    finally:
        client.close()


async def generate_download_url(
    settings: StorageSettings,
    key: str,
    expires_seconds: int = 300,
) -> str:
    if not key.startswith("workspaces/") or ".." in key.split("/"):
        raise StorageConfigurationError("Object key must be workspace-scoped")
    if expires_seconds < 1 or expires_seconds > 3600:
        raise StorageConfigurationError("Download URL TTL must be between 1 and 3600 seconds")
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        _executor,
        _download_url_sync,
        settings,
        key,
        expires_seconds,
    )


def _create_multipart_sync(
    settings: StorageSettings,
    key: str,
    content_type: str,
) -> str:
    client = _object_client(settings)
    try:
        response = client.create_multipart_upload(
            Bucket=settings.bucket,
            Key=key,
            ContentType=content_type,
        )
        upload_id = response.get("UploadId")
        if not isinstance(upload_id, str) or not upload_id:
            raise StorageConnectionError("Provider did not return a multipart upload ID")
        return upload_id
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("Multipart upload could not be initialized") from exc
    finally:
        client.close()


async def create_multipart_upload(
    settings: StorageSettings,
    key: str,
    content_type: str,
) -> str:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        _executor,
        _create_multipart_sync,
        settings,
        key,
        content_type,
    )


def _upload_part_sync(
    settings: StorageSettings,
    key: str,
    upload_id: str,
    part_number: int,
    content: bytes,
) -> str:
    client = _object_client(settings)
    try:
        response = client.upload_part(
            Bucket=settings.bucket,
            Key=key,
            UploadId=upload_id,
            PartNumber=part_number,
            Body=content,
        )
        etag = response.get("ETag")
        if not isinstance(etag, str) or not etag:
            raise StorageConnectionError("Provider did not return a part ETag")
        return etag.strip('"')
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("Multipart part could not be uploaded") from exc
    finally:
        client.close()


async def upload_multipart_part(
    settings: StorageSettings,
    key: str,
    upload_id: str,
    part_number: int,
    content: bytes,
) -> str:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        _executor,
        _upload_part_sync,
        settings,
        key,
        upload_id,
        part_number,
        content,
    )


def _complete_multipart_sync(
    settings: StorageSettings,
    key: str,
    upload_id: str,
    parts: list[dict[str, object]],
) -> None:
    client = _object_client(settings)
    try:
        client.complete_multipart_upload(
            Bucket=settings.bucket,
            Key=key,
            UploadId=upload_id,
            MultipartUpload={"Parts": parts},
        )
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("Multipart upload could not be completed") from exc
    finally:
        client.close()


async def complete_multipart_upload(
    settings: StorageSettings,
    key: str,
    upload_id: str,
    parts: list[dict[str, object]],
) -> None:
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(
        _executor,
        _complete_multipart_sync,
        settings,
        key,
        upload_id,
        parts,
    )


def _abort_multipart_sync(
    settings: StorageSettings,
    key: str,
    upload_id: str,
) -> None:
    client = _object_client(settings)
    try:
        client.abort_multipart_upload(
            Bucket=settings.bucket,
            Key=key,
            UploadId=upload_id,
        )
    except (BotoCoreError, ClientError) as exc:
        raise StorageConnectionError("Multipart upload could not be aborted") from exc
    finally:
        client.close()


async def abort_multipart_upload(
    settings: StorageSettings,
    key: str,
    upload_id: str,
) -> None:
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(
        _executor,
        _abort_multipart_sync,
        settings,
        key,
        upload_id,
    )
