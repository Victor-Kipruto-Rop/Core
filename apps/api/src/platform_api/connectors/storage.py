from __future__ import annotations

import asyncio
import hashlib
import os
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, cast
from uuid import uuid4

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from platform_shared import get_settings

from .base import ConnectorError


@dataclass(frozen=True)
class StoredObject:
    object_key: str
    content_type: str
    byte_size: int
    checksum_sha256: str
    storage_backend: str


class RawObjectStore(Protocol):
    async def put(
        self, key: str, content: bytes, content_type: str = "application/json"
    ) -> StoredObject: ...

    async def verify(self, key: str, checksum_sha256: str) -> bool: ...


class _S3Writer(Protocol):
    def put_object(self, **kwargs: object) -> object: ...

    def head_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def get_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def close(self) -> None: ...


class _S3Body(Protocol):
    def read(self, amount: int) -> bytes: ...

    def close(self) -> None: ...


class LocalRawObjectStore:
    def __init__(self, root: str | Path | None = None) -> None:
        self.root = Path(root or get_settings().raw_storage_path).resolve()

    async def put(
        self, key: str, content: bytes, content_type: str = "application/json"
    ) -> StoredObject:
        return await asyncio.to_thread(self._put_sync, key, content, content_type)

    async def verify(self, key: str, checksum_sha256: str) -> bool:
        return await asyncio.to_thread(self._verify_sync, key, checksum_sha256)

    def _verify_sync(self, key: str, checksum_sha256: str) -> bool:
        path = (self.root / key).resolve()
        if self.root not in path.parents or not path.is_file():
            return False
        return _file_checksum(path) == checksum_sha256

    def _put_sync(self, key: str, content: bytes, content_type: str) -> StoredObject:
        target = (self.root / key).resolve()
        if self.root not in target.parents:
            raise ConnectorError(
                "UNSAFE_OBJECT_KEY", "Raw object path escaped the configured storage root."
            )
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(target.parent, 0o700)
        if not target.exists():
            partial = target.with_name(f".{target.name}.{uuid4().hex}.partial")
            try:
                descriptor = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(descriptor, "wb") as file:
                    file.write(content)
                    file.flush()
                    os.fsync(file.fileno())
                os.replace(partial, target)
            finally:
                partial.unlink(missing_ok=True)
        else:
            os.chmod(target, 0o600)
            if (
                target.stat().st_size != len(content)
                or _file_checksum(target) != hashlib.sha256(content).hexdigest()
            ):
                raise ConnectorError(
                    "RAW_OBJECT_CONFLICT", "The existing raw object does not match its content key."
                )
        return StoredObject(
            object_key=key,
            content_type=content_type,
            byte_size=len(content),
            checksum_sha256=hashlib.sha256(content).hexdigest(),
            storage_backend="local",
        )


def _file_checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class S3RawObjectStore:
    """Persist content-addressed raw batches in a configured S3-compatible bucket."""

    _executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="core-raw-s3")

    def __init__(self, *, bucket: str | None = None) -> None:
        settings = get_settings()
        self.bucket = bucket or settings.s3_bucket
        self.endpoint = settings.s3_endpoint_url
        self.region = settings.s3_region
        self.access_key = settings.s3_access_key.get_secret_value()
        self.secret_key = settings.s3_secret_key.get_secret_value()

    async def put(
        self, key: str, content: bytes, content_type: str = "application/json"
    ) -> StoredObject:
        if not key.startswith("workspaces/") or ".." in key.split("/"):
            raise ConnectorError("UNSAFE_OBJECT_KEY", "The object key is not workspace-scoped.")
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(
            self._executor, self._put_sync, key, content, content_type
        )

    async def verify(self, key: str, checksum_sha256: str) -> bool:
        if not key.startswith("workspaces/") or ".." in key.split("/"):
            return False
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, self._verify_sync, key, checksum_sha256)

    def _client(self) -> _S3Writer:
        # boto3 generates S3 methods at runtime; the private protocol fixes this seam's types.
        return cast(
            _S3Writer,
            boto3.client(  # pyright: ignore[reportUnknownMemberType]
                "s3",
                endpoint_url=self.endpoint,
                region_name=self.region,
                aws_access_key_id=self.access_key,
                aws_secret_access_key=self.secret_key,
            ),
        )

    def _verify_sync(self, key: str, checksum_sha256: str) -> bool:
        client = self._client()
        try:
            return self._hash_remote_body(client, key) == checksum_sha256
        except (BotoCoreError, ClientError) as exc:
            raise ConnectorError(
                "RAW_OBJECT_READ_FAILED", "The raw storage object could not be read."
            ) from exc
        finally:
            client.close()

    def _hash_remote_body(self, client: _S3Writer, key: str) -> str:
        response = client.get_object(Bucket=self.bucket, Key=key)
        body = cast(_S3Body, response["Body"])
        try:
            downloaded = hashlib.sha256()
            for chunk in iter(lambda: body.read(1024 * 1024), b""):
                downloaded.update(chunk)
            return downloaded.hexdigest()
        finally:
            body.close()

    def _put_sync(self, key: str, content: bytes, content_type: str) -> StoredObject:
        checksum = hashlib.sha256(content).hexdigest()
        client = self._client()
        try:
            client.put_object(
                Bucket=self.bucket,
                Key=key,
                Body=content,
                ContentType=content_type,
                Metadata={"sha256": checksum},
            )
            head = client.head_object(Bucket=self.bucket, Key=key)
            metadata = head.get("Metadata")
            stored_checksum = (
                cast(Mapping[str, object], metadata).get("sha256")
                if isinstance(metadata, Mapping)
                else None
            )
            if head.get("ContentLength") != len(content) or stored_checksum != checksum:
                raise ConnectorError(
                    "RAW_OBJECT_INTEGRITY_FAILED",
                    "The stored object failed integrity verification.",
                )
            if self._hash_remote_body(client, key) != checksum:
                raise ConnectorError(
                    "RAW_OBJECT_INTEGRITY_FAILED",
                    "The stored object failed integrity verification.",
                )
        except (BotoCoreError, ClientError) as exc:
            raise ConnectorError(
                "RAW_OBJECT_WRITE_FAILED", "The object storage write failed.", retryable=True
            ) from exc
        finally:
            client.close()
        return StoredObject(
            object_key=key,
            content_type=content_type,
            byte_size=len(content),
            checksum_sha256=checksum,
            storage_backend="s3",
        )


def get_raw_object_store(backend: str | None = None) -> RawObjectStore:
    """Select the configured destination without changing existing stored keys."""
    selected = backend or get_settings().raw_storage_backend
    if selected == "s3":
        return S3RawObjectStore()
    if selected == "local":
        return LocalRawObjectStore()
    raise ConnectorError("STORAGE_BACKEND_UNAVAILABLE", "The storage backend is unavailable.")
