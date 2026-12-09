from __future__ import annotations

import asyncio
import csv
import hashlib
import json
import zipfile
from collections.abc import AsyncIterator, Mapping
from pathlib import Path
from typing import Any, cast

from defusedxml import ElementTree
from platform_shared import get_settings
from pydantic import Field

from .base import (
    BaseConnector,
    ConnectorCapabilities,
    ConnectorConfig,
    ConnectorError,
    ConnectorResult,
    ExtractContext,
    FieldDefinition,
    StreamDefinition,
)
from .primitives import RetryPolicy

MAX_FILE_BYTES = 100 * 1024 * 1024


class FileConfig(ConnectorConfig):
    path: str = Field(min_length=1, max_length=2048)
    sheet: str | None = None


class FileConnector(BaseConnector[FileConfig]):
    category = "file"
    config_model = FileConfig
    capabilities = ConnectorCapabilities(incremental=False, files=True)
    extension: str

    def _path(self) -> Path:
        root = Path(get_settings().connector_file_root).resolve()
        path = (root / self.config.path).resolve()
        if path != root and root not in path.parents:
            raise ConnectorError(
                "UNSAFE_FILE_PATH", "The requested file is outside the configured root."
            )
        if not path.is_file() or path.suffix.lower() != self.extension:
            raise ConnectorError("FILE_NOT_FOUND", "The configured source file is unavailable.")
        if path.stat().st_size > MAX_FILE_BYTES:
            raise ConnectorError("FILE_TOO_LARGE", "The source file exceeds the 100 MiB limit.")
        return path

    async def _read(self, limit: int | None) -> tuple[str, list[Mapping[str, Any]]]:
        try:
            return await asyncio.to_thread(self._read_sync, limit)
        except ConnectorError:
            raise
        except (OSError, ValueError, UnicodeError, zipfile.BadZipFile) as exc:
            raise ConnectorError(
                "FILE_READ_FAILED", "The source file could not be parsed."
            ) from exc

    def _read_sync(self, limit: int | None) -> tuple[str, list[Mapping[str, object]]]:
        raise NotImplementedError

    async def test_connection(self) -> ConnectorResult:
        _, records = await self._read(1)
        return ConnectorResult(tuple(records[:1]))

    async def discover(self) -> tuple[StreamDefinition, ...]:
        stream, records = await self._read(1)
        sample: Mapping[str, object] | None = records[0] if records else None
        fields = tuple(
            FieldDefinition(str(name), _infer_type(value))
            for name, value in (sample.items() if sample is not None else ())
        )
        return (StreamDefinition(stream, fields),)

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        _, records = await self._read(limit)
        return ConnectorResult(tuple(records))

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        if context.cancellation_requested:
            raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
        _, records = await self._read(context.limit)
        size = max(1, context.batch_size)
        for offset in range(0, len(records), size):
            if context.cancellation_requested:
                raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
            yield ConnectorResult(tuple(records[offset : offset + size]))


class CsvConnector(FileConnector):
    key = "csv"
    name = "CSV"
    extension = ".csv"

    def _read_sync(self, limit: int | None) -> tuple[str, list[Mapping[str, object]]]:
        records: list[Mapping[str, object]] = []
        with self._path().open(encoding="utf-8-sig", newline="") as file:
            for row in csv.DictReader(file):
                records.append(cast(Mapping[str, object], dict(row)))
                if limit is not None and len(records) >= limit:
                    break
        return Path(self.config.path).stem, records


class JsonConnector(FileConnector):
    key = "json"
    name = "JSON"
    extension = ".json"

    def _read_sync(self, limit: int | None) -> tuple[str, list[Mapping[str, object]]]:
        with self._path().open(encoding="utf-8") as file:
            payload: Any = json.load(file)
        if isinstance(payload, list):
            rows = cast(list[object], payload)
        elif isinstance(payload, Mapping):
            data = cast(Mapping[str, Any], payload)
            candidate: object = data.get("records", data.get("data", [data]))
            rows = cast(list[object], candidate) if isinstance(candidate, list) else []
        else:
            raise ConnectorError(
                "INVALID_FILE_FORMAT", "JSON must contain an object or array of records."
            )
        if not all(isinstance(row, Mapping) for row in rows):
            raise ConnectorError("INVALID_FILE_FORMAT", "JSON records must be objects.")
        parsed_rows = [cast(Mapping[str, object], row) for row in rows]
        return (
            Path(self.config.path).stem,
            list(parsed_rows[:limit] if limit is not None else parsed_rows),
        )


class ExcelConnector(FileConnector):
    key = "excel"
    name = "Excel"
    extension = ".xlsx"

    def _read_sync(self, limit: int | None) -> tuple[str, list[Mapping[str, object]]]:
        from openpyxl import load_workbook

        workbook_type = cast(Any, load_workbook)
        workbook: Any = workbook_type(self._path(), read_only=True, data_only=True)
        try:
            sheet_name = self.config.sheet or workbook.sheetnames[0]
            if sheet_name not in workbook.sheetnames:
                raise ConnectorError("STREAM_NOT_FOUND", "The requested worksheet does not exist.")
            iterator: Any = workbook[sheet_name].iter_rows(values_only=True)
            headers = cast(tuple[object, ...], next(iterator, ()))
            names = [
                str(value) if value is not None else f"column_{index + 1}"
                for index, value in enumerate(headers)
            ]
            records: list[Mapping[str, object]] = []
            for raw_row in iterator:
                row = cast(tuple[object, ...], raw_row)
                records.append(cast(Mapping[str, object], dict(zip(names, row, strict=False))))
                if limit is not None and len(records) >= limit:
                    break
            return sheet_name, records
        finally:
            workbook.close()


class ParquetConnector(FileConnector):
    key = "parquet"
    name = "Parquet"
    extension = ".parquet"

    def _read_sync(self, limit: int | None) -> tuple[str, list[Mapping[str, object]]]:
        import pyarrow.parquet as parquet

        parquet_module = cast(Any, parquet)
        parquet_file: Any = parquet_module.ParquetFile(self._path())
        batch_size = limit if limit is not None else 65_536
        records: list[Mapping[str, object]] = []
        for batch in parquet_file.iter_batches(batch_size=max(1, batch_size)):
            records.extend(cast(list[Mapping[str, object]], batch.to_pylist()))
            if limit is not None and len(records) >= limit:
                del records[limit:]
                break
        return Path(self.config.path).stem, records


class PdfConnector(FileConnector):
    key = "pdf"
    name = "PDF"
    category = "document"
    extension = ".pdf"
    capabilities = ConnectorCapabilities(incremental=False, files=True)

    def _read_sync(self, limit: int | None) -> tuple[str, list[Mapping[str, object]]]:
        from pypdf import PdfReader

        reader_type = cast(Any, PdfReader)
        reader: Any = reader_type(self._path())
        pages = reader.pages[:limit] if limit is not None else reader.pages
        records: list[Mapping[str, object]] = [
            {"page_number": index + 1, "text": page.extract_text() or ""}
            for index, page in enumerate(pages)
        ]
        return Path(self.config.path).name, records


class RssConfig(ConnectorConfig):
    url: str = Field(min_length=8, max_length=2048)
    timeout_seconds: float = Field(default=20, gt=0, le=120)


class RssConnector(BaseConnector[RssConfig]):
    key = "rss"
    name = "RSS"
    category = "streaming"
    config_model = RssConfig
    capabilities = ConnectorCapabilities(incremental=True, pagination=True)

    def __init__(
        self,
        config: Mapping[str, Any],
        credential: Mapping[str, Any] | None = None,
    ) -> None:
        super().__init__(config, credential)
        self.retry_policy = RetryPolicy()

    async def _items(self) -> list[Mapping[str, object]]:
        import httpx

        from .security import validate_remote_url

        await validate_remote_url(
            self.config.url, allow_private=get_settings().app_env == "testing"
        )

        async def get_feed() -> bytes:
            try:
                async with httpx.AsyncClient(
                    timeout=self.config.timeout_seconds,
                    follow_redirects=False,
                    trust_env=False,
                ) as client:
                    async with client.stream("GET", self.config.url) as response:
                        if response.status_code == 429 or response.status_code >= 500:
                            raise ConnectorError(
                                "HTTP_UPSTREAM_ERROR",
                                "The feed source is unavailable.",
                                retryable=True,
                            )
                        if response.is_error:
                            raise ConnectorError(
                                "HTTP_UPSTREAM_ERROR", "The feed source rejected the request."
                            )
                        content_length = response.headers.get("content-length")
                        if (
                            content_length is not None
                            and content_length.isdecimal()
                            and int(content_length) > 10 * 1024 * 1024
                        ):
                            raise ConnectorError(
                                "RESPONSE_TOO_LARGE",
                                "The feed exceeds the 10 MiB parsing limit.",
                            )
                        content = bytearray()
                        async for chunk in response.aiter_bytes():
                            content.extend(chunk)
                            if len(content) > 10 * 1024 * 1024:
                                raise ConnectorError(
                                    "RESPONSE_TOO_LARGE",
                                    "The feed exceeds the 10 MiB parsing limit.",
                                )
                        return bytes(content)
            except httpx.TimeoutException as exc:
                raise ConnectorError(
                    "TIMEOUT", "The feed request timed out.", retryable=True
                ) from exc
            except httpx.NetworkError as exc:
                raise ConnectorError(
                    "CONNECTION_FAILED",
                    "The feed source could not be reached.",
                    retryable=True,
                ) from exc

        content = await self.retry_policy.run(get_feed)
        try:
            root: Any = ElementTree.fromstring(content)
        except ElementTree.ParseError as exc:
            raise ConnectorError("INVALID_RESPONSE", "The RSS/Atom document is malformed.") from exc
        items: list[Mapping[str, object]] = []
        items_xml = list(root.iter())
        for item in items_xml:
            if item.tag.split("}")[-1].lower() in {"item", "entry"}:
                children = list(item)
                values = {child.tag.split("}")[-1]: child.text or "" for child in children}
                items.append(values)
        return items

    async def test_connection(self) -> ConnectorResult:
        return ConnectorResult(tuple((await self._items())[:1]))

    async def discover(self) -> tuple[StreamDefinition, ...]:
        records = await self._items()
        fields = tuple(
            FieldDefinition(str(key), "string") for key in (records[0].keys() if records else ())
        )
        return (StreamDefinition("items", fields),)

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream
        return ConnectorResult(tuple((await self._items())[:limit]))

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        if context.cancellation_requested:
            raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
        records = await self._items()
        previous = context.checkpoint.get("guid")
        if previous is not None:
            prior_index = next(
                (
                    index
                    for index, record in enumerate(records)
                    if _rss_identity(record) == previous
                ),
                None,
            )
            if prior_index is not None:
                records = records[:prior_index]
        if context.limit is not None:
            records = records[: context.limit]
        for offset in range(0, len(records), max(1, context.batch_size)):
            if context.cancellation_requested:
                raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
            batch = records[offset : offset + max(1, context.batch_size)]
            if batch:
                yield ConnectorResult(
                    tuple(batch),
                    {"guid": _rss_identity(batch[-1])},
                    offset + len(batch) < len(records),
                )


def _infer_type(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, (dict, list)):
        return "object" if isinstance(value, dict) else "array"
    return "string"


def _rss_identity(record: Mapping[str, object]) -> str:
    value = record.get("guid") or record.get("id") or record.get("link")
    if value:
        return str(value)
    encoded = json.dumps(record, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode()).hexdigest()
