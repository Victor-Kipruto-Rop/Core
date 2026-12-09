import hashlib
from datetime import UTC, datetime
from io import BytesIO
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from platform_api.api.v1.endpoints.pipeline_schedules import (
    _contains_sensitive_value,
    _schedule_document,
    _validate_schedule_dates,
)
from platform_api.api.v1.endpoints.pipeline_triggers import (
    _subscription_document,
    _validate_event_type,
)
from platform_api.connectors.databases import _encode_cursor, _infer_type
from platform_api.connectors.runtime import (
    _contains_inline_secret,
    _schema_diff,
    _schema_fields,
)
from platform_api.models.pipeline import PipelineEventSubscription, PipelineSchedule
from platform_api.storage.providers import (
    StorageSettings,
    _abort_multipart_sync,
    _complete_multipart_sync,
    _delete_object_sync,
    _download_url_sync,
    _open_verified_stream_sync,
    _put_object_sync,
    _read_object_sync,
    _upload_part_sync,
)


def schedule_row() -> PipelineSchedule:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    return PipelineSchedule(
        id=uuid4(),
        workspace_id=uuid4(),
        pipeline_id=uuid4(),
        schedule_type="cron",
        cron_expression="*/5 * * * *",
        timezone="UTC",
        enabled=True,
        start_at=now,
        end_at=None,
        next_run_at=now,
        last_run_at=None,
        misfire_policy="skip",
        overlap_policy="skip",
        max_catch_up=3,
        skipped_occurrences=0,
        execution_parameters={"limit": 10},
        created_at=now,
        updated_at=now,
    )


def test_schedule_pure_helpers_cover_documents_and_validation() -> None:
    row = schedule_row()
    document = _schedule_document(row)
    assert document["cron_expression"] == "*/5 * * * *"
    assert document["execution_parameters"] == {"limit": 10}
    assert _contains_sensitive_value({"nested": {"api_key": "x"}})
    assert _contains_sensitive_value(["x", {"password": "x"}])
    assert not _contains_sensitive_value({"limit": 10})
    _validate_schedule_dates(
        datetime(2026, 1, 1, tzinfo=UTC),
        datetime(2026, 1, 2, tzinfo=UTC),
    )
    with pytest.raises(ValueError, match="timezone"):
        _validate_schedule_dates(datetime(2026, 1, 1), None)
    with pytest.raises(ValueError, match="later"):
        _validate_schedule_dates(
            datetime(2026, 1, 2, tzinfo=UTC),
            datetime(2026, 1, 1, tzinfo=UTC),
        )


def test_trigger_helpers_cover_validation_and_document() -> None:
    assert _validate_event_type("order.completed") == "order.completed"
    for value in ("UPPER", "../bad", "", "x y"):
        with pytest.raises(ValueError):
            _validate_event_type(value)
    now = datetime(2026, 1, 1, tzinfo=UTC)
    subscription = PipelineEventSubscription(
        id=uuid4(),
        workspace_id=uuid4(),
        pipeline_id=uuid4(),
        event_type="order.completed",
        source_id=uuid4(),
        enabled=True,
        filter_={"status": "paid"},
        created_at=now,
        updated_at=now,
    )
    document = _subscription_document(subscription)
    assert document["event_type"] == "order.completed"
    assert document["filter"] == {"status": "paid"}


def test_connector_secret_and_schema_helpers() -> None:
    assert _contains_inline_secret({"headers": {"Authorization": "secret"}})
    assert _contains_inline_secret(["safe", {"api_token": "secret"}])
    assert not _contains_inline_secret({"host": "db.example.test"})
    assert _schema_fields([{"name": "id", "data_type": "integer"}]) == {
        "id": {"name": "id", "data_type": "integer"}
    }
    assert _schema_fields(None) == {}
    assert _schema_diff(None, {"fields": []}) == [{"change": "schema_created"}]
    changes = _schema_diff(
        {"fields": [{"name": "old", "data_type": "string"}, {"name": "id", "data_type": "string"}]},
        {
            "fields": [
                {"name": "id", "data_type": "integer"},
                {"name": "new", "data_type": "string"},
            ]
        },
    )
    assert {"change": "field_added", "field": "new"} in changes
    assert {"change": "field_removed", "field": "old"} in changes
    assert any(change["change"] == "field_type_changed" for change in changes)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (True, "boolean"),
        (1, "integer"),
        (1.25, "number"),
        ("text", "string"),
        ([1, 2], "array"),
        ({"id": 1}, "object"),
        (None, "null"),
    ],
)
def test_database_type_and_cursor_helpers(value: object, expected: str) -> None:
    assert _infer_type(value) == expected
    assert _encode_cursor({"cursor": "a/b", "offset": 3}) == {"cursor": "a/b", "offset": 3}


class RecordingClient:
    def __init__(self) -> None:
        self.deleted = False
        self.closed = False
        self.content = b""
        self.parts: list[dict[str, object]] = []

    def put_object(self, **kwargs: object) -> dict[str, object]:
        body = kwargs["Body"]
        assert isinstance(body, bytes)
        self.content = body
        return {"ETag": '"put-etag"'}

    def head_object(self, **kwargs: object) -> dict[str, object]:
        return {
            "ContentLength": len(self.content),
            "Metadata": {"sha256": hashlib.sha256(self.content).hexdigest()},
        }

    def get_object(self, **kwargs: object) -> dict[str, object]:
        return {
            "Body": BytesIO(self.content),
            "ContentLength": len(self.content),
            "ContentType": "application/octet-stream",
            "ETag": '"read-etag"',
            "Metadata": {"sha256": hashlib.sha256(self.content).hexdigest()},
        }

    def delete_object(self, **kwargs: object) -> dict[str, object]:
        self.deleted = True
        return {}

    def generate_presigned_url(self, *args: object, **kwargs: object) -> str:
        return "https://storage.example.test/download"

    def create_multipart_upload(self, **kwargs: object) -> dict[str, object]:
        return {"UploadId": "upload-id"}

    def upload_part(self, **kwargs: object) -> dict[str, object]:
        return {"ETag": '"part-etag"'}

    def complete_multipart_upload(self, **kwargs: object) -> dict[str, object]:
        self.parts = cast(list[dict[str, object]], kwargs["MultipartUpload"]["Parts"])
        return {}

    def abort_multipart_upload(self, **kwargs: object) -> dict[str, object]:
        return {}

    def close(self) -> None:
        self.closed = True


def settings() -> StorageSettings:
    return StorageSettings(
        provider="minio",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="test-bucket",
        access_key_id="access",
        secret_access_key="secret",
    )


def test_storage_sync_helpers_round_trip(monkeypatch: pytest.MonkeyPatch) -> None:
    client = RecordingClient()
    monkeypatch.setattr(
        "platform_api.storage.providers._object_client",
        lambda _settings: client,
    )
    result = _put_object_sync(
        settings(), "workspaces/w/objects/file.bin", b"payload", "application/octet-stream"
    )
    assert result.byte_size == 7
    content, content_type, etag = _read_object_sync(
        settings(), "workspaces/w/objects/file.bin", 100
    )
    assert content == b"payload"
    assert content_type == "application/octet-stream"
    assert etag == "read-etag"
    _delete_object_sync(settings(), "workspaces/w/objects/file.bin")
    assert client.deleted
    assert _download_url_sync(settings(), "workspaces/w/objects/file.bin", 300).startswith(
        "https://"
    )
    assert client.closed


def test_storage_multipart_and_verified_stream_helpers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = RecordingClient()
    client.content = b"payload"
    monkeypatch.setattr(
        "platform_api.storage.providers._object_client",
        lambda _settings: client,
    )
    assert (
        __import__(
            "platform_api.storage.providers",
            fromlist=["_create_multipart_sync"],
        )._create_multipart_sync(settings(), "workspaces/w/file.bin", "application/octet-stream")
        == "upload-id"
    )
    assert (
        _upload_part_sync(
            settings(),
            "workspaces/w/file.bin",
            "upload-id",
            1,
            b"payload",
        )
        == "part-etag"
    )
    _complete_multipart_sync(
        settings(),
        "workspaces/w/file.bin",
        "upload-id",
        [{"PartNumber": 1, "ETag": "part-etag"}],
    )
    _abort_multipart_sync(
        settings(),
        "workspaces/w/file.bin",
        "upload-id",
    )
    opened_client, body = _open_verified_stream_sync(
        settings(),
        "workspaces/w/file.bin",
        7,
        hashlib.sha256(b"payload").hexdigest(),
    )
    assert opened_client is client
    assert body is not None


def test_storage_document_guards_and_hold_document() -> None:
    from fastapi import HTTPException
    from platform_api.api.v1.endpoints.storage import (
        _hold_document,
        _require_workspace_object_key,
    )

    workspace_id = uuid4()
    _require_workspace_object_key(
        f"workspaces/{workspace_id}/documents/file.txt",
        workspace_id,
    )
    with pytest.raises(HTTPException):
        _require_workspace_object_key(
            "workspaces/another/documents/file.txt",
            workspace_id,
        )
    now = datetime(2026, 1, 1, tzinfo=UTC)
    hold = SimpleNamespace(
        id=uuid4(),
        object_id=uuid4(),
        status="active",
        reason="retain",
        created_at=now,
        release_reason=None,
        released_at=None,
    )
    assert _hold_document(hold)["reason"] == "retain"
