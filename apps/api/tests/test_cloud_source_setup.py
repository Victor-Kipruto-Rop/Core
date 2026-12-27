from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints import connector_operations
from platform_api.connectors.base import ConnectorError, ConnectorResult, ExtractContext
from platform_api.connectors.google_drive import GoogleDriveConnector


@pytest.mark.asyncio
async def test_drive_option_downloads_binary_content_without_exporting_native_docs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from platform_api.connectors import google_drive

    async def validation(url: str, **_: object) -> str:
        return url

    monkeypatch.setattr(google_drive, "validate_remote_url", validation)
    requests: list[httpx.Request] = []

    async def responder(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.params.get("alt") == "media":
            return httpx.Response(200, content=b"fixture-bytes")
        if not request.url.params.get("pageToken"):
            return httpx.Response(
                200,
                json={
                    "files": [
                        {"id": "document-1", "mimeType": "application/vnd.google-apps.document"}
                    ],
                    "nextPageToken": "second-page",
                },
            )
        return httpx.Response(
            200,
            json={
                "files": [
                    {"id": "file-1", "mimeType": "text/csv", "capabilities": {"canDownload": True}}
                ]
            },
        )

    connector = GoogleDriveConnector(
        {
            "folder_id": "fixture-folder",
            "mime_types": ["text/csv", "application/pdf"],
            "include_file_content": True,
        },
        {"access_token": "fixture-token"},
        transport=httpx.MockTransport(responder),
    )
    rows = [
        row
        async for batch in connector.extract(ExtractContext(checkpoint={}, limit=2, batch_size=2))
        for row in batch.records
    ]
    assert rows[0]["content_state"] == "metadata_only"
    assert rows[1]["content_base64"] == "Zml4dHVyZS1ieXRlcw=="
    assert requests[0].url.params["q"] == (
        "trashed = false and 'fixture-folder' in parents and "
        "(mimeType = 'text/csv' or mimeType = 'application/pdf')"
    )
    assert requests[0].url.params["pageSize"] == "1"
    assert [req.url.path for req in requests if req.url.params.get("alt") == "media"] == [
        "/drive/v3/files/file-1"
    ]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("initial", "after_error", "after_success"),
    [("draft", "error", "active"), ("disabled", "disabled", "disabled")],
)
async def test_source_can_recover_failed_connection_without_reviving_disabled_source(
    monkeypatch: pytest.MonkeyPatch, initial: str, after_error: str, after_success: str
) -> None:
    workspace_id, source_id = uuid4(), uuid4()
    source = SimpleNamespace(id=source_id, status=initial, last_connection_test_at=None)
    connection = SimpleNamespace(
        test_connection=AsyncMock(
            side_effect=[
                ConnectorError("CONNECTION_FAILED", "Fixture unavailable"),
                ConnectorResult(()),
            ]
        )
    )
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())
    request = SimpleNamespace(state=SimpleNamespace(correlation_id="fixture"))
    monkeypatch.setattr(
        connector_operations,
        "_load_source",
        AsyncMock(return_value=(source, SimpleNamespace(key="s3"))),
    )
    monkeypatch.setattr(
        connector_operations, "create_connector", AsyncMock(return_value=connection)
    )
    with pytest.raises(HTTPException):
        await connector_operations.test_connection(workspace_id, source_id, request, None, session)
    assert source.status == after_error
    session.add.assert_called_once()
    event = session.add.call_args.args[0]
    assert event.workspace_id == workspace_id and event.aggregate_id == source_id
    assert event.event_type == "data_source.connection_failed"
    restored = await connector_operations.test_connection(
        workspace_id, source_id, request, None, session
    )
    assert restored["data"] == {"success": True, "sample_count": 0}
    assert source.status == after_success
    assert source.last_connection_test_at is not None
    assert session.commit.await_count == 2


@pytest.mark.asyncio
async def test_google_metadata_is_retained_when_download_is_disallowed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connector = GoogleDriveConnector({"include_file_content": True}, {"access_token": "fixture"})
    download = AsyncMock()
    monkeypatch.setattr(connector, "_download_file", download)
    result = await connector._include_file_contents(
        "fixture",
        [
            {
                "id": "file-no-download",
                "mimeType": "text/csv",
                "capabilities": {"canDownload": False},
            },
        ],
    )
    assert result[0]["content_state"] == "download_not_allowed"
    assert "content_base64" not in result[0]
    download.assert_not_awaited()


@pytest.mark.asyncio
async def test_drive_extract_follows_empty_pages_and_preserves_resume_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from platform_api.connectors import google_drive

    async def validation(url: str, **_: object) -> str:
        return url

    monkeypatch.setattr(google_drive, "validate_remote_url", validation)
    tokens: list[str | None] = []

    async def responder(request: httpx.Request) -> httpx.Response:
        token = request.url.params.get("pageToken")
        tokens.append(token)
        pages = {
            None: {"files": [], "nextPageToken": "first"},
            "first": {
                "files": [{"id": "file-1", "mimeType": "text/csv"}],
                "nextPageToken": "empty",
            },
            "empty": {"files": [], "nextPageToken": "last"},
            "last": {"files": [{"id": "file-2", "mimeType": "text/csv"}]},
        }
        return httpx.Response(200, json=pages[token])

    connector = GoogleDriveConnector(
        {"page_size": 1},
        {"access_token": "fixture-token"},
        transport=httpx.MockTransport(responder),
    )
    first = [batch async for batch in connector.extract(ExtractContext(checkpoint={}, limit=1))]
    assert len(first) == 1
    assert first[0].records == ({"id": "file-1", "mimeType": "text/csv"},)
    assert first[0].next_checkpoint == {"page_token": "empty"}
    resumed = [
        batch
        async for batch in connector.extract(ExtractContext(checkpoint=first[0].next_checkpoint))
    ]
    assert len(resumed) == 1
    assert resumed[0].records == ({"id": "file-2", "mimeType": "text/csv"},)
    assert resumed[0].next_checkpoint == {}
    assert tokens == [None, "first", "empty", "last"]


@pytest.mark.asyncio
async def test_drive_extract_rejects_repeated_continuation_token(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connector = GoogleDriveConnector({}, {"access_token": "fixture"})
    request = AsyncMock(
        side_effect=[
            httpx.Response(200, json={"files": [], "nextPageToken": "again"}),
            httpx.Response(200, json={"files": [], "nextPageToken": "again"}),
        ]
    )
    monkeypatch.setattr(connector, "_request", request)
    with pytest.raises(ConnectorError, match="repeated"):
        _ = [batch async for batch in connector.extract(ExtractContext(checkpoint={}))]
    assert request.await_count == 2
