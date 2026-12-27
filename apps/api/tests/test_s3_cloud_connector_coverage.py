import base64
from datetime import UTC, datetime
from io import BytesIO
from typing import Any

import pytest
from platform_api.connectors.base import ConnectorError, ExtractContext
from platform_api.connectors.cloud import S3Connector


class S3Client:
    def __init__(self) -> None:
        self.closed = False

    def head_bucket(self, **_kwargs: object) -> None:
        return None

    def list_objects_v2(self, **_kwargs: object) -> dict[str, Any]:
        return {
            "Contents": [
                {
                    "Key": "bronze/orders.csv",
                    "Size": 7,
                    "ETag": '"etag"',
                    "LastModified": datetime(2026, 1, 1, tzinfo=UTC),
                }
            ],
            "IsTruncated": False,
        }

    def get_object(self, **_kwargs: object) -> dict[str, Any]:
        return {"Body": BytesIO(b"content")}

    def close(self) -> None:
        self.closed = True


@pytest.mark.asyncio
async def test_s3_connector_test_discover_preview_and_extract(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connector = S3Connector(
        {"bucket": "test-bucket", "prefix": "bronze/", "region": "us-east-1"},
        {"access_key": "access", "secret_key": "secret"},
    )
    client = S3Client()

    async def allow_endpoint() -> None:
        return None

    monkeypatch.setattr(connector, "_validate_endpoint", allow_endpoint)
    monkeypatch.setattr(connector, "_client", lambda: client)

    await connector.test_connection()
    streams = await connector.discover()
    assert streams[0].name == "bronze/"
    preview = await connector.preview(None, 10)
    assert preview.records[0]["key"] == "bronze/orders.csv"
    batches = [
        batch
        async for batch in connector.extract(ExtractContext(checkpoint={}, limit=10, batch_size=10))
    ]
    assert batches
    encoded = batches[0].records[0]["content_base64"]
    assert base64.b64decode(str(encoded)) == b"content"
    assert client.closed


def test_external_s3_uses_workspace_credential_names(monkeypatch: pytest.MonkeyPatch) -> None:
    import boto3

    calls = []

    def client(*args: object, **kwargs: object) -> S3Client:
        calls.append((args, kwargs))
        return S3Client()

    monkeypatch.setattr(boto3, "client", client)
    credentials = {
        "access_key_id": "fixture-access",
        "secret_access_key": "fixture-secret",
        "session_token": "fixture-session",
    }
    connector = S3Connector(
        {"bucket": "fixtures", "endpoint_url": "https://objects.example.test"},
        credentials,
    )
    connector._client()
    assert calls[0][1]["aws_access_key_id"] == credentials["access_key_id"]
    assert calls[0][1]["aws_secret_access_key"] == credentials["secret_access_key"]
    assert calls[0][1]["aws_session_token"] == credentials["session_token"]


@pytest.mark.parametrize("credential", [{}, {"access_key_id": "incomplete-fixture"}])
def test_custom_s3_never_borrows_server_credentials(credential: dict[str, str]) -> None:
    connector = S3Connector(
        {"bucket": "fixtures", "endpoint_url": "https://objects.example.test"}, credential
    )
    with pytest.raises(ConnectorError, match="workspace S3 credential"):
        connector._client()


class PagedS3Client(S3Client):
    def __init__(self, pages: dict[str | None, dict[str, Any]]) -> None:
        super().__init__()
        self.pages = pages
        self.tokens: list[str | None] = []
        self.keys: list[str] = []

    def list_objects_v2(self, **kwargs: Any) -> dict[str, Any]:
        assert kwargs["Bucket"] == "fixtures"
        assert kwargs["Prefix"] == "pilot/"
        token = kwargs.get("ContinuationToken")
        self.tokens.append(token)
        return self.pages[token]

    def get_object(self, **kwargs: Any) -> dict[str, Any]:
        assert kwargs["Bucket"] == "fixtures"
        self.keys.append(kwargs["Key"])
        return {"Body": BytesIO(kwargs["Key"].encode())}


def page(keys: list[str], token: str | None = None) -> dict[str, Any]:
    return {
        "Contents": [{"Key": key, "Size": len(key), "ETag": '"fixture"'} for key in keys],
        "IsTruncated": token is not None,
        **({"NextContinuationToken": token} if token is not None else {}),
    }


def paged_connector(monkeypatch: pytest.MonkeyPatch, client: PagedS3Client) -> S3Connector:
    connector = S3Connector(
        {"bucket": "fixtures", "prefix": "pilot/", "page_size": 1},
        {"access_key": "fixture", "secret_key": "fixture"},
    )

    async def allow_endpoint() -> None:
        return None

    monkeypatch.setattr(connector, "_validate_endpoint", allow_endpoint)
    monkeypatch.setattr(connector, "_client", lambda: client)
    return connector


@pytest.mark.asyncio
async def test_s3_extract_empty_pages_resume_and_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    client = PagedS3Client(
        {
            None: page([], "first"),
            "first": page(["pilot/alpha.csv"], "empty"),
            "empty": page([], "last"),
            "last": page(["pilot/beta.csv"]),
        }
    )
    connector = paged_connector(monkeypatch, client)
    first = [batch async for batch in connector.extract(ExtractContext(limit=1))]
    assert len(first) == 1
    assert not first[0].has_more
    assert first[0].next_checkpoint == {"continuation_token": "empty"}
    resumed = [
        batch
        async for batch in connector.extract(ExtractContext(checkpoint=first[0].next_checkpoint))
    ]
    assert len(resumed) == 1
    assert resumed[0].next_checkpoint == {}
    assert client.tokens == [None, "first", "empty", "last"]
    assert client.keys == ["pilot/alpha.csv", "pilot/beta.csv"]
    for batch, expected in zip(first + resumed, client.keys, strict=True):
        assert base64.b64decode(str(batch.records[0]["content_base64"])) == expected.encode()
    assert client.closed


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("pages", "code"),
    [
        ({None: {"IsTruncated": True}}, "S3_INVALID_PAGE"),
        ({None: {"IsTruncated": True, "NextContinuationToken": 1}}, "S3_INVALID_PAGE"),
        ({None: page([], "again"), "again": page([], "again")}, "PAGINATION_LOOP"),
        (
            {None: page([], "one"), "one": page([], "two"), "two": page([], "one")},
            "PAGINATION_LOOP",
        ),
        ({None: page(["outside/must-not-read.csv"])}, "S3_PREFIX_MISMATCH"),
        ({None: page(["pilot/a.csv", "pilot/b.csv"])}, "S3_INVALID_PAGE"),
    ],
)
async def test_s3_invalid_page_fails_before_reads(
    monkeypatch: pytest.MonkeyPatch, pages: dict[str | None, dict[str, Any]], code: str
) -> None:
    client = PagedS3Client(pages)
    connector = paged_connector(monkeypatch, client)
    with pytest.raises(ConnectorError) as error:
        _ = [batch async for batch in connector.extract(ExtractContext())]
    assert error.value.code == code
    assert client.keys == []
    assert client.closed


@pytest.mark.asyncio
async def test_s3_preview_rejects_out_of_prefix_key(monkeypatch: pytest.MonkeyPatch) -> None:
    client = PagedS3Client({None: page(["pilot-other/secret.csv"])})
    connector = paged_connector(monkeypatch, client)
    with pytest.raises(ConnectorError) as error:
        await connector.preview(None, 1)
    assert error.value.code == "S3_PREFIX_MISMATCH"
    assert client.keys == []


@pytest.mark.asyncio
async def test_s3_invalid_resume_token_fails_without_listing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = PagedS3Client({})
    connector = paged_connector(monkeypatch, client)
    with pytest.raises(ConnectorError) as error:
        _ = [
            batch
            async for batch in connector.extract(
                ExtractContext(checkpoint={"continuation_token": 7})
            )
        ]
    assert error.value.code == "INVALID_CHECKPOINT"
    assert client.tokens == []
    assert client.closed


@pytest.mark.asyncio
async def test_s3_extract_enforces_byte_cap_and_closes_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from platform_api.connectors import cloud

    monkeypatch.setattr(cloud, "MAX_S3_OBJECT_BYTES", 4)
    client = PagedS3Client({None: page(["pilot/a.csv"])})
    connector = paged_connector(monkeypatch, client)
    body = BytesIO(b"12345")
    monkeypatch.setattr(client, "get_object", lambda **_: {"Body": body})
    with pytest.raises(ConnectorError) as error:
        _ = [batch async for batch in connector.extract(ExtractContext())]
    assert error.value.code == "S3_OBJECT_TOO_LARGE"
    assert client.closed and body.closed
