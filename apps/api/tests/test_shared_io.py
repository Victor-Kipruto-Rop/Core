import hashlib
import json
from types import SimpleNamespace
from typing import cast

import pytest
from dagster import InputContext, OutputContext
from platform_api.orchestration.shared_io import (
    MAX_OUTPUT_BYTES,
    CoreS3JsonIOManager,
)


class Body:
    def __init__(self, content: bytes) -> None:
        self.content = content
        self.closed = False

    def read(self, amount: int) -> bytes:
        return self.content[:amount]

    def close(self) -> None:
        self.closed = True


class Client:
    def __init__(self) -> None:
        self.content = b""
        self.key = ""
        self.reported_checksum: str | None = None
        self.reported_size: int | None = None
        self.body: Body | None = None
        self.closed = False

    def put_object(self, **kwargs: object) -> object:
        body = kwargs["Body"]
        key = kwargs["Key"]
        assert isinstance(body, bytes)
        assert isinstance(key, str)
        self.content = body
        self.key = key
        return {}

    def head_object(self, **_kwargs: object) -> dict[str, object]:
        checksum = self.reported_checksum or hashlib.sha256(self.content).hexdigest()
        size = self.reported_size if self.reported_size is not None else len(self.content)
        return {"ContentLength": size, "Metadata": {"sha256": checksum}}

    def get_object(self, **_kwargs: object) -> dict[str, object]:
        self.body = Body(self.content)
        return {
            "Body": self.body,
            "ContentLength": (
                self.reported_size if self.reported_size is not None else len(self.content)
            ),
            "Metadata": {
                "sha256": self.reported_checksum or hashlib.sha256(self.content).hexdigest()
            },
        }

    def close(self) -> None:
        self.closed = True


def manager_with(client: Client, monkeypatch: pytest.MonkeyPatch) -> CoreS3JsonIOManager:
    manager = CoreS3JsonIOManager(
        bucket="dagster",
        endpoint="http://minio:9000",
        region="us-east-1",
        access_key="access",
        secret_key="secret",
    )
    monkeypatch.setattr(manager, "_client", lambda: client)
    return manager


def test_handle_output_stores_bounded_json_with_checksum_and_encoded_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = Client()
    manager = manager_with(client, monkeypatch)
    context = cast(
        OutputContext,
        SimpleNamespace(run_id="run/id", step_key="step name", name="result:one"),
    )

    manager.handle_output(context, {"value": "core"})

    assert client.key == "dagster/outputs/run%2Fid/step%20name/result%3Aone.json"
    assert json.loads(client.content) == {"value": "core"}
    assert client.reported_checksum is None
    assert client.closed


def test_handle_output_rejects_non_objects_and_oversized_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = Client()
    manager = manager_with(client, monkeypatch)
    context = cast(
        OutputContext,
        SimpleNamespace(run_id="run", step_key="step", name="result"),
    )

    with pytest.raises(ValueError, match="must be an object"):
        manager.handle_output(context, ["not", "an", "object"])
    with pytest.raises(ValueError, match="size limit"):
        manager.handle_output(context, {"value": "x" * MAX_OUTPUT_BYTES})

    assert not client.content
    assert not client.closed


def test_handle_output_rejects_storage_integrity_mismatch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = Client()
    client.reported_checksum = "invalid"
    manager = manager_with(client, monkeypatch)
    context = cast(
        OutputContext,
        SimpleNamespace(run_id="run", step_key="step", name="result"),
    )

    with pytest.raises(RuntimeError, match="storage verification"):
        manager.handle_output(context, {"value": "core"})

    assert client.closed


def test_load_input_verifies_checksum_and_closes_resources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = Client()
    client.content = b'{"value":"core"}'
    manager = manager_with(client, monkeypatch)
    context = cast(
        InputContext,
        SimpleNamespace(
            upstream_output=SimpleNamespace(run_id="run", step_key="extract", name="result")
        ),
    )

    assert manager.load_input(context) == {"value": "core"}
    assert client.body is not None and client.body.closed
    assert client.closed


def test_load_input_rejects_missing_upstream_and_non_object_json(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = Client()
    manager = manager_with(client, monkeypatch)

    with pytest.raises(ValueError, match="no upstream output"):
        manager.load_input(cast(InputContext, SimpleNamespace(upstream_output=None)))
    assert not client.closed

    client.content = b"[]"
    context = cast(
        InputContext,
        SimpleNamespace(
            upstream_output=SimpleNamespace(run_id="run", step_key="extract", name="result")
        ),
    )
    with pytest.raises(RuntimeError, match="not a JSON object"):
        manager.load_input(context)
    assert client.body is not None and client.body.closed
    assert client.closed


def test_load_input_rejects_content_length_over_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = Client()
    client.reported_size = MAX_OUTPUT_BYTES + 1
    manager = manager_with(client, monkeypatch)
    context = cast(
        InputContext,
        SimpleNamespace(
            upstream_output=SimpleNamespace(run_id="run", step_key="extract", name="result")
        ),
    )

    with pytest.raises(RuntimeError, match="size limit"):
        manager.load_input(context)

    assert client.closed
