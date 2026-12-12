"""Load verified, workspace-scoped Parquet snapshots for analytical retrieval."""

from __future__ import annotations

import asyncio
import hashlib
import io
from pathlib import Path
from typing import Protocol, cast
from urllib.parse import urlsplit
from uuid import UUID

import pyarrow as pa
import pyarrow.parquet as pq
from platform_shared import get_settings
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..connectors.base import ConnectorError
from ..connectors.runtime import resolve_credential
from ..connectors.security import validate_remote_url
from ..models.dataset import DatasetVersion
from ..models.storage import StorageConnection, StorageObject
from ..storage.providers import (
    ProviderKey,
    StorageConfigurationError,
    StorageConnectionError,
    read_storage_object,
    resolve_storage_credentials,
)
from .analytical import AnalyticalTable

MAX_PARQUET_BYTES = 64 * 1024 * 1024
MAX_PARQUET_UNCOMPRESSED_BYTES = 256 * 1024 * 1024
MAX_PARQUET_ROWS = 1_000_000


class _ArrowTable(AnalyticalTable, Protocol):
    column_names: list[str]


class _ParquetRowGroupMetadata(Protocol):
    total_byte_size: int


class _ParquetMetadata(Protocol):
    num_rows: int
    num_row_groups: int

    def row_group(self, index: int) -> _ParquetRowGroupMetadata: ...


class _ParquetFile(Protocol):
    metadata: _ParquetMetadata

    def read(self) -> _ArrowTable: ...


class _ParquetModule(Protocol):
    def ParquetFile(  # noqa: N802 -- mirrors the third-party PyArrow method name
        self, source: io.BytesIO
    ) -> _ParquetFile: ...


class _PyArrowModule(Protocol):
    ArrowException: type[Exception]


_ARROW_EXCEPTION = cast(_PyArrowModule, pa).ArrowException


class AnalyticalSourceError(RuntimeError):
    """The selected dataset snapshot cannot be read safely."""


async def load_dataset_table(
    session: AsyncSession,
    workspace_id: UUID,
    version: DatasetVersion,
) -> _ArrowTable:
    if not version.storage_uri or not version.checksum:
        raise AnalyticalSourceError("dataset_snapshot_unavailable")
    if version.storage_connection_id is None:
        content = await _read_local_snapshot(version.storage_uri)
    else:
        content = await _read_connected_snapshot(
            session,
            workspace_id,
            version,
        )
    if hashlib.sha256(content).hexdigest() != version.checksum:
        raise AnalyticalSourceError("dataset_snapshot_integrity_failed")
    try:
        return await asyncio.to_thread(_parse_parquet, content)
    except (_ARROW_EXCEPTION, ValueError, OSError) as exc:
        raise AnalyticalSourceError("dataset_snapshot_invalid") from exc


async def _read_local_snapshot(object_key: str) -> bytes:
    root = Path(get_settings().raw_storage_path).resolve()
    path = (root / object_key).resolve()
    if root not in path.parents or path.suffix.casefold() != ".parquet":
        raise AnalyticalSourceError("dataset_snapshot_unavailable")
    try:
        size = await asyncio.to_thread(lambda: path.stat().st_size)
    except OSError as exc:
        raise AnalyticalSourceError("dataset_snapshot_unavailable") from exc
    if size > MAX_PARQUET_BYTES:
        raise AnalyticalSourceError("dataset_snapshot_too_large")
    try:
        content = await asyncio.to_thread(path.read_bytes)
    except OSError as exc:
        raise AnalyticalSourceError("dataset_snapshot_unavailable") from exc
    if len(content) > MAX_PARQUET_BYTES:
        raise AnalyticalSourceError("dataset_snapshot_too_large")
    return content


async def _read_connected_snapshot(
    session: AsyncSession,
    workspace_id: UUID,
    version: DatasetVersion,
) -> bytes:
    object_row = await session.scalar(
        select(StorageObject).where(
            StorageObject.workspace_id == workspace_id,
            StorageObject.dataset_version_id == version.id,
            StorageObject.object_key == version.storage_uri,
            StorageObject.status == "committed",
            StorageObject.deleted_at.is_(None),
        )
    )
    if (
        object_row is None
        or object_row.checksum_sha256 != version.checksum
        or object_row.byte_size > MAX_PARQUET_BYTES
        or not object_row.object_key.startswith(f"workspaces/{workspace_id}/")
    ):
        raise AnalyticalSourceError("dataset_snapshot_unavailable")
    connection = await session.scalar(
        select(StorageConnection).where(
            StorageConnection.id == version.storage_connection_id,
            StorageConnection.workspace_id == workspace_id,
            StorageConnection.status == "configured",
            StorageConnection.read_enabled.is_(True),
        )
    )
    if connection is None or not object_row.object_key.endswith(".parquet"):
        raise AnalyticalSourceError("dataset_snapshot_unavailable")
    try:
        credential = await resolve_credential(
            session,
            workspace_id,
            connection.credential_id,
        )
        storage_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        if storage_settings.endpoint:
            await validate_remote_url(
                storage_settings.endpoint,
                allow_private=(
                    storage_settings.provider == "minio"
                    and urlsplit(storage_settings.endpoint).hostname
                    in {"minio", "localhost", "127.0.0.1"}
                ),
            )
        content, _, _ = await read_storage_object(
            storage_settings,
            object_row.object_key,
            MAX_PARQUET_BYTES,
        )
    except (
        ConnectorError,
        StorageConfigurationError,
        StorageConnectionError,
        ValueError,
    ) as exc:
        raise AnalyticalSourceError("dataset_snapshot_unavailable") from exc
    return content


def _parse_parquet(content: bytes) -> _ArrowTable:
    parquet_file = cast(_ParquetModule, pq).ParquetFile(io.BytesIO(content))
    metadata = parquet_file.metadata
    uncompressed_size = sum(
        metadata.row_group(index).total_byte_size for index in range(metadata.num_row_groups)
    )
    if metadata.num_rows > MAX_PARQUET_ROWS:
        raise AnalyticalSourceError("dataset_snapshot_too_many_rows")
    if uncompressed_size > MAX_PARQUET_UNCOMPRESSED_BYTES:
        raise AnalyticalSourceError("dataset_snapshot_too_large")
    return parquet_file.read()
