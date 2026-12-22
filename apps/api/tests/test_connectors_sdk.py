from __future__ import annotations

import hashlib
import hmac
import socket
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from platform_api.connectors.base import ConnectorError, ExtractContext
from platform_api.connectors.databases import (
    MongoConnector,
    PostgreSqlConnector,
    SqlConfig,
    _encode_cursor,
    _infer_type,
    _restore_cursor,
)
from platform_api.connectors.files import CsvConnector
from platform_api.connectors.google_drive import GoogleDriveConnector
from platform_api.connectors.http import (
    GraphqlConnector,
    RestApiConnector,
    _headers,
    _json_records,
    _raise_http_error,
)
from platform_api.connectors.primitives import RetryPolicy
from platform_api.connectors.registry import connector_registry
from platform_api.connectors.security import validate_remote_url
from platform_api.connectors.webhook import verify_webhook_signature, webhook_records


@pytest.mark.asyncio
async def test_rest_connector_follows_cursor_pages_and_preserves_auth(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import platform_api.connectors.http as http_connectors

    monkeypatch.setattr(http_connectors, "httpx_allow_private", lambda: True)
    requests: list[httpx.Request] = []

    async def responder(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.params.get("cursor") == "page-2":
            return httpx.Response(200, json={"results": [{"id": 2}], "next": None})
        return httpx.Response(200, json={"results": [{"id": 1}], "next": "page-2"})

    connector = RestApiConnector(
        {
            "endpoint": "http://127.0.0.1:8000",
            "path": "/records",
            "data_path": "results",
            "next_cursor_field": "next",
            "cursor_parameter": "cursor",
            "requests_per_second": 100,
        },
        {"token": "fixture-token"},
        transport=httpx.MockTransport(responder),
    )

    first = await connector.preview(None, 1)
    assert first.records == ({"id": 1},)
    batches = [batch async for batch in connector.extract(ExtractContext(batch_size=10))]

    assert [row["id"] for batch in batches for row in batch.records] == [1, 2]
    assert requests[0].headers["Authorization"] == "Bearer fixture-token"
    assert requests[-1].url.params["cursor"] == "page-2"

    bounded = [batch async for batch in connector.extract(ExtractContext(batch_size=10, limit=1))]
    assert [row["id"] for batch in bounded for row in batch.records] == [1]


@pytest.mark.asyncio
async def test_retry_policy_retries_only_retryable_failures() -> None:
    attempts = 0

    async def operation() -> str:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise ConnectorError("TEMPORARY", "fixture unavailable", retryable=True)
        return "ok"

    result = await RetryPolicy(attempts=3, base_delay_seconds=0.001, jitter=0).run(operation)
    assert result == "ok"
    assert attempts == 3


def test_registry_marks_only_shipped_connectors_executable() -> None:
    implemented = connector_registry.get("postgresql")
    paged_http = connector_registry.get("rest-api")
    google_drive = connector_registry.get("google-drive")

    assert implemented.status == "implemented"
    assert implemented.factory is not None
    assert implemented.config_schema["type"] == "object"
    assert implemented.capabilities.incremental is True
    assert paged_http.capabilities.incremental is False
    assert google_drive.status == "implemented"
    assert google_drive.factory is not None
    assert google_drive.capabilities.files is True


@pytest.mark.asyncio
async def test_ssrf_validation_rejects_loopback_targets() -> None:
    with pytest.raises(ConnectorError, match="private network"):
        await validate_remote_url("http://127.0.0.1:9000")


@pytest.mark.asyncio
async def test_file_connector_rejects_path_traversal(monkeypatch: pytest.MonkeyPatch) -> None:
    import platform_api.connectors.files as file_connectors

    root = Path(__file__).parent / "fixtures"
    monkeypatch.setattr(
        file_connectors, "get_settings", lambda: SimpleNamespace(connector_file_root=str(root))
    )
    connector = CsvConnector({"path": "../test_connectors_sdk.py"})

    with pytest.raises(ConnectorError) as error:
        await connector.test_connection()
    assert error.value.code == "UNSAFE_FILE_PATH"


@pytest.mark.asyncio
async def test_csv_connector_reads_bounded_preview_from_fixture(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import platform_api.connectors.files as file_connectors

    root = Path(__file__).parent / "fixtures" / "connectors"
    monkeypatch.setattr(
        file_connectors,
        "get_settings",
        lambda: SimpleNamespace(connector_file_root=str(root)),
    )
    connector = CsvConnector({"path": "basic.csv"})

    result = await connector.preview(None, 1)

    assert result.records == ({"id": "1", "name": "Ada"},)


def test_connector_config_rejects_unrecognized_fields() -> None:
    with pytest.raises(ConnectorError) as error:
        RestApiConnector({"endpoint": "https://example.com", "api_key": "do-not-store"})
    assert error.value.code == "INVALID_CONFIGURATION"


@pytest.mark.asyncio
async def test_google_drive_connector_refreshes_and_lists_files(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import platform_api.connectors.google_drive as google_connectors

    async def validate_fixture(url: str, **_: object) -> str:
        del url
        return "fixture://google"

    monkeypatch.setattr(google_connectors, "validate_remote_url", validate_fixture)

    async def responder(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "fixture-access-token"})
        return httpx.Response(
            200,
            json={
                "files": [
                    {"id": "file-1", "name": "fixture.txt", "mimeType": "text/plain", "size": "7"}
                ]
            },
        )

    connector = GoogleDriveConnector(
        {"folder_id": "folder-1", "page_size": 10},
        {
            "refresh_token": "fixture-refresh",
            "client_id": "fixture-client",
            "client_secret": "fixture-secret",
        },
        transport=httpx.MockTransport(responder),
    )

    preview = await connector.preview(None, 1)

    assert preview.records == (
        {"id": "file-1", "name": "fixture.txt", "mimeType": "text/plain", "size": "7"},
    )


def test_webhook_signature_and_payload_validation() -> None:
    payload = b'{"event":"created"}'
    signature = "sha256=" + hmac.new(b"fixture-secret", payload, hashlib.sha256).hexdigest()

    assert verify_webhook_signature("fixture-secret", payload, signature)
    assert not verify_webhook_signature("wrong-secret", payload, signature)
    assert webhook_records({"event": "created"}) == ({"event": "created"},)
    with pytest.raises(ConnectorError, match="object or an array"):
        webhook_records(["not-an-object"])


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (None, "null"),
        (True, "boolean"),
        (1, "integer"),
        (1.5, "number"),
        ({"a": 1}, "object"),
        ([1], "array"),
        ("value", "string"),
    ],
)
def test_database_type_inference(value: object, expected: str) -> None:
    assert _infer_type(value) == expected


def test_database_cursor_encoding_and_restoration() -> None:
    dt = datetime(2026, 1, 1, tzinfo=None)
    day = date(2026, 1, 1)
    decimal = Decimal("12.50")
    assert _restore_cursor(_encode_cursor(dt)) == dt
    assert _restore_cursor(_encode_cursor(day)) == day
    assert _restore_cursor(_encode_cursor(decimal)) == decimal
    assert _restore_cursor({"custom": "value"}) == {"custom": "value"}


@pytest.mark.parametrize(
    ("config", "error"),
    [
        ({"host": "db", "port": 5432, "database": "app", "username": "user"}, "exactly one"),
        (
            {
                "host": "db",
                "port": 5432,
                "database": "app",
                "username": "user",
                "table": "users",
                "query": "select 1",
            },
            "exactly one",
        ),
        (
            {
                "host": "db",
                "port": 5432,
                "database": "app",
                "username": "user",
                "table": "users",
                "cursor_field": "bad-field!",
            },
            "cursor_field",
        ),
    ],
)
def test_sql_config_rejects_ambiguous_or_invalid_source(
    config: dict[str, object],
    error: str,
) -> None:
    with pytest.raises(ValueError, match=error):
        SqlConfig(**config)


def test_postgresql_connector_builds_safe_urls_and_statements() -> None:
    connector = PostgreSqlConnector(
        {
            "host": "db.example.test",
            "port": 5432,
            "database": "analytics",
            "username": "fixture",
            "table": "orders",
        },
        {"password": "fixture secret"},
    )
    assert "postgresql+asyncpg://" in connector._url()
    assert connector._statement() == "SELECT * FROM orders"


def test_postgresql_connector_rejects_query_or_unsafe_table() -> None:
    connector = PostgreSqlConnector(
        {
            "host": "db.example.test",
            "port": 5432,
            "database": "analytics",
            "username": "fixture",
            "query": "delete from users",
        },
        {"password": "fixture"},
    )
    with pytest.raises(ConnectorError, match="read-only"):
        connector._statement()


def test_mongo_config_accepts_collection_shape() -> None:
    connector = MongoConnector(
        {
            "host": "mongo",
            "port": 27017,
            "database": "analytics",
            "collection": "orders",
        },
        {"username": "fixture", "password": "fixture"},
    )
    assert connector.config.collection == "orders"
    assert connector.capabilities.incremental is True


@pytest.mark.parametrize(
    ("credential", "expected"),
    [
        ({}, {}),
        ({"token": "abc"}, {"Authorization": "Bearer abc"}),
        ({"api_key": "key"}, {"X-API-Key": "key"}),
        ({"username": "user", "password": "pass"}, {"Authorization": "Basic dXNlcjpwYXNz"}),
    ],
)
def test_http_headers_support_supported_credentials(
    credential: dict[str, object],
    expected: dict[str, str],
) -> None:
    headers = _headers(credential)
    for key, value in expected.items():
        assert headers[key] == value


@pytest.mark.parametrize(
    ("payload", "count"),
    [
        ([{"id": 1}], 1),
        ({"data": [{"id": 2}]}, 1),
        ({"results": [{"id": 3}]}, 1),
        ({"items": [{"id": 4}]}, 1),
        ({"records": [{"id": 5}]}, 1),
        ({"id": 6}, 1),
        ("invalid", 0),
    ],
)
def test_json_records_extract_supported_shapes(payload: object, count: int) -> None:
    assert len(_json_records(payload)) == count


@pytest.mark.parametrize(
    ("status", "retryable"),
    [
        (429, True),
        (500, True),
        (404, False),
        (401, False),
    ],
)
def test_http_error_mapping(status: int, retryable: bool) -> None:
    response = httpx.Response(status)
    if status < 400:
        _raise_http_error(response)
        return
    with pytest.raises(ConnectorError) as error:
        _raise_http_error(response)
    assert error.value.retryable is retryable


@pytest.mark.asyncio
async def test_graphql_connector_preview_uses_mock_transport(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def resolve_fixture(host: str, port: int) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        assert (host, port) == ("example.com", 443)
        return [
            (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", ("93.184.216.34", port))
        ]

    monkeypatch.setattr(socket, "getaddrinfo", resolve_fixture)

    async def responder(request: httpx.Request) -> httpx.Response:
        del request
        return httpx.Response(
            200,
            json={
                "data": {
                    "orders": {
                        "items": [{"id": 1}],
                        "pageInfo": {"next": "cursor-2"},
                    }
                }
            },
        )

    connector = GraphqlConnector(
        {
            "endpoint": "https://example.com/graphql",
            "query": "query { orders { items { id } pageInfo { next } } }",
            "root_field": "orders.items",
            "next_cursor_path": "pageInfo.next",
        },
        transport=httpx.MockTransport(responder),
    )
    result = await connector.preview(None, 1)
    assert result.records == ({"id": 1},)
