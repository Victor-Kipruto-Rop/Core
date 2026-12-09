"""Verify Dagster step handoff against an isolated local S3 bucket."""

import os
from typing import Protocol, cast
from urllib.parse import urlsplit
from uuid import uuid4

import boto3
import pytest
from dagster import build_input_context, build_output_context
from platform_api.orchestration.shared_io import CoreS3JsonIOManager, _object_key

pytestmark = pytest.mark.integration


class _S3TestClient(Protocol):
    def create_bucket(self, **kwargs: str) -> object: ...

    def put_object(self, **kwargs: object) -> object: ...

    def delete_object(self, **kwargs: str) -> object: ...

    def delete_bucket(self, **kwargs: str) -> object: ...

    def close(self) -> None: ...


def test_dagster_step_output_cross_process_handoff() -> None:
    endpoint = os.getenv("S3_ENDPOINT_URL", "http://127.0.0.1:9000")
    if os.getenv("APP_ENV", "development") not in {"development", "testing"}:
        pytest.fail("Dagster S3 integration requires a development or testing environment")
    if urlsplit(endpoint).hostname not in {"localhost", "127.0.0.1", "minio"}:
        pytest.fail("Dagster S3 integration refuses a non-local endpoint")

    bucket = f"dagster-test-{uuid4().hex}"
    run_id = uuid4().hex
    step_key = "upstream"
    output_name = "result"
    key = _object_key(run_id, step_key, output_name)
    region = os.getenv("S3_REGION", "us-east-1")
    access_key = os.getenv("S3_ACCESS_KEY", "data-platform")
    secret_key = os.getenv("S3_SECRET_KEY", "development-only")
    client = cast(
        _S3TestClient,
        boto3.client(  # pyright: ignore[reportUnknownMemberType] -- generated boto3 client
            "s3",
            endpoint_url=endpoint,
            region_name=region,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
        ),
    )
    created = False
    try:
        try:
            client.create_bucket(Bucket=bucket)
            created = True
        except Exception as exc:
            if os.getenv("REQUIRE_INFRASTRUCTURE") == "1":
                pytest.fail(f"MinIO unavailable: {type(exc).__name__}")
            pytest.skip(f"MinIO unavailable: {type(exc).__name__}")

        producer = CoreS3JsonIOManager(bucket, endpoint, region, access_key, secret_key)
        output = build_output_context(name=output_name, step_key=step_key, run_id=run_id)
        producer.handle_output(output, {"count": 3, "nested": {"valid": True}})

        consumer = CoreS3JsonIOManager(bucket, endpoint, region, access_key, secret_key)
        input_context = build_input_context(upstream_output=output)
        assert consumer.load_input(input_context) == {
            "count": 3,
            "nested": {"valid": True},
        }

        client.put_object(
            Bucket=bucket,
            Key=key,
            Body=b'{"count":4}',
            Metadata={"sha256": "0" * 64},
        )
        with pytest.raises(RuntimeError, match="checksum"):
            consumer.load_input(input_context)
    finally:
        if created:
            client.delete_object(Bucket=bucket, Key=key)
            client.delete_bucket(Bucket=bucket)
        client.close()
