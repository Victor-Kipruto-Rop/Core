import base64
from datetime import UTC, datetime
from io import BytesIO
from typing import Any

import pytest
from platform_api.connectors.base import ExtractContext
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
                    "Key": "orders.csv",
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
        {"bucket": "test-bucket", "prefix": "bronze", "region": "us-east-1"},
        {"access_key": "access", "secret_key": "secret"},
    )
    client = S3Client()

    async def allow_endpoint() -> None:
        return None

    monkeypatch.setattr(connector, "_validate_endpoint", allow_endpoint)
    monkeypatch.setattr(connector, "_client", lambda: client)

    await connector.test_connection()
    streams = await connector.discover()
    assert streams[0].name == "bronze"
    preview = await connector.preview(None, 10)
    assert preview.records[0]["key"] == "orders.csv"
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
    from platform_api.connectors.base import ConnectorError

    connector = S3Connector(
        {"bucket": "fixtures", "endpoint_url": "https://objects.example.test"}, credential
    )
    with pytest.raises(ConnectorError, match="workspace S3 credential"):
        connector._client()
