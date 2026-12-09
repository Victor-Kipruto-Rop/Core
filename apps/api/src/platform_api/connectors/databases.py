from __future__ import annotations

import re
from collections.abc import AsyncIterator, Mapping
from datetime import date, datetime
from decimal import Decimal
from typing import Any, cast
from urllib.parse import quote_plus

from pydantic import Field, model_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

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
from .security import validate_remote_host

_IDENTIFIER = re.compile(r"^[A-Za-z_][A-Za-z0-9_$]*$")
_READ_ONLY = re.compile(r"^\s*SELECT\b", re.IGNORECASE)


class SqlConfig(ConnectorConfig):
    host: str = Field(min_length=1, max_length=255)
    port: int = Field(ge=1, le=65535)
    database: str = Field(min_length=1, max_length=255)
    username: str = Field(min_length=1, max_length=255)
    table: str | None = None
    query: str | None = None
    cursor_field: str | None = None
    batch_size: int = Field(default=500, ge=1, le=5000)

    @model_validator(mode="after")
    def validate_source(self) -> SqlConfig:
        if bool(self.table) == bool(self.query):
            raise ValueError("Configure exactly one of table or query.")
        if self.cursor_field and not _IDENTIFIER.fullmatch(self.cursor_field):
            raise ValueError("cursor_field must be a SQL identifier.")
        return self


class SqlConnector(BaseConnector[SqlConfig]):
    category = "database"
    config_model = SqlConfig
    capabilities = ConnectorCapabilities(incremental=True, pagination=True)
    dialect: str

    def __init__(
        self, config: Mapping[str, Any], credential: Mapping[str, Any] | None = None
    ) -> None:
        super().__init__(config, credential)
        self.retry_policy = RetryPolicy()

    def _url(self) -> str:
        password = self.credential.get("password")
        if not isinstance(password, str):
            raise ConnectorError(
                "CREDENTIAL_REQUIRED", "A database password credential is required."
            )
        if self.dialect == "postgresql":
            driver = "postgresql+asyncpg"
        else:
            driver = "mysql+aiomysql"
        return (
            f"{driver}://{quote_plus(self.config.username)}:{quote_plus(password)}"
            f"@{self.config.host}:{self.config.port}/{quote_plus(self.config.database)}"
        )

    def _statement(self) -> str:
        if self.config.query:
            query = self.config.query.strip().rstrip(";")
            if ";" in query or not _READ_ONLY.match(query):
                raise ConnectorError("UNSAFE_QUERY", "Only read-only SQL queries are supported.")
            return query
        if not self.config.table or not _IDENTIFIER.fullmatch(self.config.table):
            raise ConnectorError(
                "INVALID_CONFIGURATION", "A valid table or read-only query is required."
            )
        # Table and cursor identifiers are constrained; connector inputs use bound values.
        return f"SELECT * FROM {self.config.table}"  # noqa: S608

    async def _query(
        self,
        limit: int,
        offset: int = 0,
        cursor_value: Any = None,
    ) -> tuple[list[Mapping[str, object]], tuple[str, ...]]:
        return await self.retry_policy.run(lambda: self._query_once(limit, offset, cursor_value))

    async def _query_once(
        self,
        limit: int,
        offset: int,
        cursor_value: Any,
    ) -> tuple[list[Mapping[str, object]], tuple[str, ...]]:
        await validate_remote_host(self.config.host)
        engine = create_async_engine(self._url(), pool_pre_ping=True, pool_size=1, max_overflow=0)
        try:
            async with engine.connect() as connection:
                statement = self._statement()
                if self.config.cursor_field:
                    if self.config.query:
                        statement = f"SELECT * FROM ({statement}) AS connector_source"  # noqa: S608
                    if cursor_value is not None:
                        statement += f" WHERE {self.config.cursor_field} > :cursor_value"  # noqa: S608
                    statement += f" ORDER BY {self.config.cursor_field} ASC LIMIT :limit"  # noqa: S608
                    params: dict[str, Any] = {"limit": limit}
                    if cursor_value is not None:
                        params["cursor_value"] = cursor_value
                    result = await connection.execute(
                        text(statement),  # noqa: S608
                        params,
                    )
                elif self.config.query:
                    result = await connection.execute(
                        text(
                            f"SELECT * FROM ({statement}) AS connector_source "  # noqa: S608
                            "LIMIT :limit OFFSET :offset"
                        ),
                        {"limit": limit, "offset": offset},
                    )
                else:
                    result = await connection.execute(
                        text(f"{statement} LIMIT :limit OFFSET :offset"),  # noqa: S608
                        {"limit": limit, "offset": offset},
                    )
                columns = cast(tuple[str, ...], tuple(result.keys()))
                rows = cast(
                    list[Mapping[str, object]],
                    [dict(row) for row in result.mappings().all()],
                )
                return rows, columns
        except ConnectorError:
            raise
        except Exception as exc:
            raise ConnectorError(
                "DATABASE_ERROR",
                "The database operation failed.",
                retryable=any(
                    token in type(exc).__name__.lower()
                    for token in ("timeout", "connection", "operational", "interface")
                ),
            ) from exc
        finally:
            await engine.dispose()

    async def test_connection(self) -> ConnectorResult:
        await validate_remote_host(self.config.host)

        async def test_once() -> None:
            engine = create_async_engine(
                self._url(), pool_pre_ping=True, pool_size=1, max_overflow=0
            )
            try:
                async with engine.connect() as connection:
                    await connection.execute(text("SELECT 1"))
            except Exception as exc:
                raise ConnectorError(
                    "CONNECTION_FAILED", "The database connection failed.", retryable=True
                ) from exc
            finally:
                await engine.dispose()

        await self.retry_policy.run(test_once)
        return ConnectorResult(())

    async def discover(self) -> tuple[StreamDefinition, ...]:
        if not self.config.table:
            rows, columns = await self._query(1)
            fields = tuple(
                FieldDefinition(column, _infer_type(rows[0].get(column) if rows else None))
                for column in columns
            )
            return (StreamDefinition("query", fields),)
        if not _IDENTIFIER.fullmatch(self.config.table):
            raise ConnectorError("INVALID_CONFIGURATION", "A valid table name is required.")
        await validate_remote_host(self.config.host)
        engine = create_async_engine(self._url(), pool_pre_ping=True, pool_size=1, max_overflow=0)
        try:
            async with engine.connect() as connection:
                # Table names are restricted to simple identifiers before interpolating SQL.
                result = await connection.execute(
                    text(f"SELECT * FROM {self.config.table} LIMIT 0")  # noqa: S608
                )
                fields = tuple(
                    FieldDefinition(name, "unknown", nullable=True)
                    for name in cast(tuple[str, ...], tuple(result.keys()))
                )
        except Exception as exc:
            raise ConnectorError("DATABASE_ERROR", "Table schema discovery failed.") from exc
        finally:
            await engine.dispose()
        return (StreamDefinition(self.config.table, fields),)

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream
        rows, _ = await self._query(limit)
        return ConnectorResult(tuple(rows))

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        page_size = min(self.config.batch_size, context.batch_size)
        checkpoint_offset = context.checkpoint.get("offset", 0)
        offset = int(checkpoint_offset) if isinstance(checkpoint_offset, (str, int)) else 0
        cursor = _restore_cursor(context.checkpoint.get("cursor"))
        total = 0
        while context.limit is None or total < context.limit:
            if context.cancellation_requested:
                raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
            size = min(page_size, context.limit - total) if context.limit is not None else page_size
            rows, _ = await self._query(
                size,
                offset,
                cursor_value=cursor if self.config.cursor_field else None,
            )
            if not rows:
                return
            if self.config.cursor_field:
                cursor_value = rows[-1].get(self.config.cursor_field)
                cursor = _encode_cursor(cursor_value)
            else:
                offset += len(rows)
            total += len(rows)
            yield ConnectorResult(
                tuple(rows),
                {"cursor": cursor} if self.config.cursor_field else {"offset": offset},
                len(rows) == size and (context.limit is None or total < context.limit),
            )
            if len(rows) < size:
                return


class PostgreSqlConnector(SqlConnector):
    key = "postgresql"
    name = "PostgreSQL"
    dialect = "postgresql"


class MySqlConnector(SqlConnector):
    key = "mysql"
    name = "MySQL"
    dialect = "mysql"


class MongoConfig(ConnectorConfig):
    host: str = Field(min_length=1, max_length=255)
    port: int = Field(default=27017, ge=1, le=65535)
    database: str = Field(min_length=1, max_length=255)
    collection: str = Field(min_length=1, max_length=255)
    cursor_field: str = Field(default="_id", min_length=1, max_length=255)
    batch_size: int = Field(default=500, ge=1, le=5000)


class MongoConnector(BaseConnector[MongoConfig]):
    key = "mongodb"
    name = "MongoDB"
    category = "database"
    config_model = MongoConfig
    capabilities = ConnectorCapabilities(incremental=True, pagination=True)

    def __init__(
        self, config: Mapping[str, Any], credential: Mapping[str, Any] | None = None
    ) -> None:
        super().__init__(config, credential)
        self.retry_policy = RetryPolicy()

    async def _collection(self) -> tuple[Any, Any]:
        await validate_remote_host(self.config.host)
        try:
            from pymongo import AsyncMongoClient
        except ImportError as exc:
            raise ConnectorError(
                "DEPENDENCY_UNAVAILABLE", "The MongoDB driver is not installed."
            ) from exc
        username = self.credential.get("username")
        password = self.credential.get("password")
        auth = ""
        if isinstance(username, str) and isinstance(password, str):
            auth = f"{quote_plus(username)}:{quote_plus(password)}@"
        client_type = cast(Any, AsyncMongoClient)
        client: Any = client_type(
            f"mongodb://{auth}{self.config.host}:{self.config.port}/",
            serverSelectionTimeoutMS=5000,
            connectTimeoutMS=5000,
        )
        return client, client[self.config.database][self.config.collection]

    async def test_connection(self) -> ConnectorResult:
        async def test_once() -> None:
            client, collection = await self._collection()
            try:
                await client.admin.command("ping")
                await collection.find_one({}, projection={"_id": 1})
            except Exception as exc:
                raise ConnectorError(
                    "CONNECTION_FAILED", "The MongoDB connection failed.", retryable=True
                ) from exc
            finally:
                await client.close()

        await self.retry_policy.run(test_once)
        return ConnectorResult(())

    async def discover(self) -> tuple[StreamDefinition, ...]:
        async def discover_once() -> Any:
            client, collection = await self._collection()
            try:
                return await collection.find_one()
            except Exception as exc:
                raise ConnectorError(
                    "DATABASE_ERROR", "MongoDB schema discovery failed.", retryable=True
                ) from exc
            finally:
                await client.close()

        row = await self.retry_policy.run(discover_once)
        row_data: Mapping[str, object] = (
            cast(Mapping[str, object], row) if isinstance(row, Mapping) else {}
        )
        fields = tuple(
            FieldDefinition(str(name), _infer_type(value)) for name, value in row_data.items()
        )
        return (
            StreamDefinition(
                self.config.collection,
                fields,
                ("_id",),
                self.config.cursor_field,
            ),
        )

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream

        async def preview_once() -> list[dict[str, object]]:
            client, collection = await self._collection()
            try:
                cursor = collection.find().sort(self.config.cursor_field, 1).limit(limit)
                rows = cast(list[dict[str, object]], await cursor.to_list(length=limit))
                for row in rows:
                    if "_id" in row:
                        row["_id"] = str(row["_id"])
                return rows
            except Exception as exc:
                raise ConnectorError(
                    "DATABASE_ERROR", "MongoDB preview failed.", retryable=True
                ) from exc
            finally:
                await client.close()

        rows = await self.retry_policy.run(preview_once)
        return ConnectorResult(tuple(rows))

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        client, collection = await self._collection()
        try:
            last_cursor = context.checkpoint.get("cursor")
            remaining = context.limit
            while remaining is None or remaining > 0:
                if context.cancellation_requested:
                    raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
                size = min(self.config.batch_size, context.batch_size)
                if remaining is not None:
                    size = min(size, remaining)
                query: dict[str, Any] = {}
                if last_cursor is not None:
                    from bson import ObjectId

                    cursor_text = str(last_cursor)
                    value: Any = (
                        ObjectId(cursor_text) if ObjectId.is_valid(cursor_text) else cursor_text
                    )
                    query[self.config.cursor_field] = {"$gt": value}
                query_for_page = dict(query)
                size_for_page = size

                async def fetch_rows(
                    page_query: dict[str, Any] = query_for_page,
                    page_size: int = size_for_page,
                ) -> list[dict[str, object]]:
                    try:
                        return cast(
                            list[dict[str, object]],
                            await collection.find(page_query)
                            .sort(self.config.cursor_field, 1)
                            .limit(page_size)
                            .to_list(length=page_size),
                        )
                    except Exception as exc:
                        raise ConnectorError(
                            "DATABASE_ERROR", "MongoDB extraction failed.", retryable=True
                        ) from exc

                rows = await self.retry_policy.run(fetch_rows)
                if not rows:
                    return
                last_cursor = rows[-1].get(self.config.cursor_field)
                if last_cursor is not None:
                    last_cursor = str(last_cursor)
                if remaining is not None:
                    remaining -= len(rows)
                for row in rows:
                    if "_id" in row:
                        row["_id"] = str(row["_id"])
                yield ConnectorResult(
                    tuple(rows),
                    {"cursor": last_cursor} if last_cursor is not None else {},
                    len(rows) == size,
                )
                if len(rows) < size:
                    return
        except ConnectorError:
            raise
        except Exception as exc:
            raise ConnectorError(
                "DATABASE_ERROR", "MongoDB extraction failed.", retryable=True
            ) from exc
        finally:
            await client.close()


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


def _encode_cursor(value: object) -> object:
    if isinstance(value, datetime):
        return {"type": "datetime", "value": value.isoformat()}
    if isinstance(value, date):
        return {"type": "date", "value": value.isoformat()}
    if isinstance(value, Decimal):
        return {"type": "decimal", "value": str(value)}
    return cast(Mapping[str, object], value) if isinstance(value, Mapping) else value


def _restore_cursor(value: object) -> object:
    if not isinstance(value, Mapping):
        return value
    cursor_data = cast(Mapping[str, object], value)
    cursor_text = cursor_data.get("value")
    kind = cursor_data.get("type")
    if isinstance(cursor_text, str):
        if kind == "datetime":
            return datetime.fromisoformat(cursor_text)
        if kind == "date":
            return date.fromisoformat(cursor_text)
        if kind == "decimal":
            return Decimal(cursor_text)
    return cast(Mapping[str, object], value)
