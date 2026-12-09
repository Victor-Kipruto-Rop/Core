"""Bounded JSON handoff between Dagster steps on separate worker hosts."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from typing import Protocol, cast
from urllib.parse import quote

import boto3
from botocore.config import Config
from dagster import InputContext, IOManager, OutputContext, io_manager
from fastapi.encoders import jsonable_encoder
from platform_shared import get_settings

MAX_OUTPUT_BYTES = 16 * 1024 * 1024


class _ObjectBody(Protocol):
    def read(self, amount: int) -> bytes: ...

    def close(self) -> None: ...


class _Client(Protocol):
    def put_object(self, **kwargs: object) -> object: ...

    def head_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def get_object(self, **kwargs: object) -> Mapping[str, object]: ...

    def close(self) -> None: ...


def _object_key(run_id: str, step_key: str, output_name: str) -> str:
    return (
        "/".join(
            [
                "dagster",
                "outputs",
                *(quote(value, safe="") for value in (run_id, step_key, output_name)),
            ]
        )
        + ".json"
    )


class CoreS3JsonIOManager(IOManager):
    """Share only JSON-compatible Core task metadata, never pickled Python objects."""

    def __init__(self, bucket: str, endpoint: str, region: str, access_key: str, secret_key: str):
        self.bucket = bucket
        self.endpoint = endpoint
        self.region = region
        self.access_key = access_key
        self.secret_key = secret_key

    def _client(self) -> _Client:
        return cast(
            _Client,
            boto3.client(  # pyright: ignore[reportUnknownMemberType] -- generated boto3 client
                "s3",
                endpoint_url=self.endpoint,
                region_name=self.region,
                aws_access_key_id=self.access_key,
                aws_secret_access_key=self.secret_key,
                config=Config(connect_timeout=5, read_timeout=60, retries={"max_attempts": 3}),
            ),
        )

    def handle_output(self, context: OutputContext, obj: object) -> None:
        if not isinstance(obj, Mapping):
            raise ValueError("Dagster step output must be an object")
        content = json.dumps(jsonable_encoder(obj), sort_keys=True, separators=(",", ":")).encode(
            "utf-8"
        )
        if len(content) > MAX_OUTPUT_BYTES:
            raise ValueError("Dagster step output exceeds the size limit")
        checksum = hashlib.sha256(content).hexdigest()
        key = _object_key(context.run_id, context.step_key, context.name)
        client = self._client()
        try:
            client.put_object(
                Bucket=self.bucket,
                Key=key,
                Body=content,
                ContentType="application/json",
                Metadata={"sha256": checksum},
            )
            stored = client.head_object(Bucket=self.bucket, Key=key)
            metadata = stored.get("Metadata")
            typed_metadata: Mapping[str, object] = (
                cast(Mapping[str, object], metadata) if isinstance(metadata, Mapping) else {}
            )
            stored_checksum = typed_metadata.get("sha256")
            if stored.get("ContentLength") != len(content) or stored_checksum != checksum:
                raise RuntimeError("Dagster step output failed storage verification")
        finally:
            client.close()

    def load_input(self, context: InputContext) -> dict[str, object]:
        upstream = context.upstream_output
        if upstream is None:
            raise ValueError("Dagster step input has no upstream output")
        key = _object_key(upstream.run_id, upstream.step_key, upstream.name)
        client = self._client()
        try:
            response = client.get_object(Bucket=self.bucket, Key=key)
            content_length = response.get("ContentLength")
            if not isinstance(content_length, int) or content_length > MAX_OUTPUT_BYTES:
                raise RuntimeError("Dagster step input exceeds the size limit")
            body = cast(_ObjectBody, response["Body"])
            try:
                content = body.read(MAX_OUTPUT_BYTES + 1)
            finally:
                body.close()
            metadata = response.get("Metadata")
            typed_metadata: Mapping[str, object] = (
                cast(Mapping[str, object], metadata) if isinstance(metadata, Mapping) else {}
            )
            stored_checksum = typed_metadata.get("sha256")
            if (
                len(content) > MAX_OUTPUT_BYTES
                or hashlib.sha256(content).hexdigest() != stored_checksum
            ):
                raise RuntimeError("Dagster step input failed checksum verification")
            decoded: object = json.loads(content)
            if not isinstance(decoded, dict):
                raise RuntimeError("Dagster step input is not a JSON object")
            typed_decoded = cast(dict[object, object], decoded)
            if not all(isinstance(key, str) for key in typed_decoded):
                raise RuntimeError("Dagster step input is not a JSON object")
            return cast(dict[str, object], typed_decoded)
        finally:
            client.close()


@io_manager
def core_s3_json_io_manager(_context: object) -> CoreS3JsonIOManager:
    settings = get_settings()
    if not settings.dagster_s3_bucket:
        raise RuntimeError("DAGSTER_S3_BUCKET is required for distributed execution")
    return CoreS3JsonIOManager(
        settings.dagster_s3_bucket,
        settings.s3_endpoint_url,
        settings.s3_region,
        settings.s3_access_key.get_secret_value(),
        settings.s3_secret_key.get_secret_value(),
    )
