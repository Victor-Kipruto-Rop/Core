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
