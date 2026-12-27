from __future__ import annotations

import asyncio
import base64
from collections.abc import AsyncIterator, Mapping
from datetime import datetime
from typing import Any, cast
from urllib.parse import urlsplit

from platform_shared import get_settings
from pydantic import Field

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
from .security import validate_remote_url

MAX_S3_OBJECT_BYTES = 16 * 1024 * 1024


class S3Config(ConnectorConfig):
    bucket: str = Field(min_length=3, max_length=255)
    prefix: str = Field(default="", max_length=1024)
    endpoint_url: str | None = Field(default=None, max_length=2048)
    region: str | None = Field(default=None, max_length=64)
    page_size: int = Field(default=100, ge=1, le=1000)


class S3Connector(BaseConnector[S3Config]):
    key = "s3"
    name = "S3-compatible storage"
    category = "cloud_storage"
    config_model = S3Config
    capabilities = ConnectorCapabilities(incremental=False, pagination=True, files=True)

    def __init__(
        self,
        config: Mapping[str, Any],
        credential: Mapping[str, Any] | None = None,
    ) -> None:
        super().__init__(config, credential)
        self.retry_policy = RetryPolicy()

    def _client(self) -> Any:
        try:
            import boto3
        except ImportError as exc:
            raise ConnectorError(
                "DEPENDENCY_UNAVAILABLE", "The S3 client is not installed."
            ) from exc
        settings = get_settings()
        endpoint = self.config.endpoint_url or settings.s3_endpoint_url
        if (
            self.credential
            or endpoint != settings.s3_endpoint_url
            or settings.app_env == "production"
        ):
            access_key = self.credential.get("access_key_id") or self.credential.get("access_key")
            secret_key = self.credential.get("secret_access_key") or self.credential.get(
                "secret_key"
            )
        else:
            access_key = settings.s3_access_key.get_secret_value()
            secret_key = settings.s3_secret_key.get_secret_value()
        if (
            not isinstance(access_key, str)
            or not access_key.strip()
            or not isinstance(secret_key, str)
            or not secret_key.strip()
        ):
            raise ConnectorError(
                "CREDENTIAL_REQUIRED", "Attach a complete workspace S3 credential for this source."
            )
        session_token = self.credential.get("session_token")
        if session_token is not None and not isinstance(session_token, str):
            raise ConnectorError("CREDENTIAL_FORMAT_INVALID", "The S3 session token is invalid.")
        boto3_module = cast(Any, boto3)
        client: Any = boto3_module.client(
            "s3",
            endpoint_url=endpoint,
            region_name=self.config.region or settings.s3_region,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            aws_session_token=session_token or None,
        )
        return client

    async def _validate_endpoint(self) -> None:
        settings = get_settings()
        endpoint = self.config.endpoint_url or settings.s3_endpoint_url
        if endpoint != settings.s3_endpoint_url:
            try:
                external = urlsplit(endpoint)
                port = external.port
            except ValueError as exc:
                raise ConnectorError(
                    "UNSAFE_URL", "The object storage endpoint is invalid."
                ) from exc
            if external.scheme != "https" or external.query or port == 0:
                raise ConnectorError(
                    "UNSAFE_URL",
                    "External object storage sources require HTTPS without query parameters.",
                )
        await validate_remote_url(
            endpoint,
            allow_private=endpoint == settings.s3_endpoint_url or settings.app_env == "testing",
        )

    async def _list(
        self,
        checkpoint: Mapping[str, object],
        *,
        max_keys: int | None = None,
    ) -> tuple[list[Mapping[str, object]], dict[str, object], bool]:
        await self._validate_endpoint()
        client = self._client()
        kwargs: dict[str, Any] = {
            "Bucket": self.config.bucket,
            "Prefix": self.config.prefix,
            "MaxKeys": max_keys or self.config.page_size,
        }
        token = checkpoint.get("continuation_token")
        if token is not None:
            if not isinstance(token, str) or not token:
                client.close()
                raise ConnectorError("INVALID_CHECKPOINT", "S3 continuation token is invalid.")
            kwargs["ContinuationToken"] = token

        async def list_once() -> Mapping[str, Any]:
            try:
                return cast(
                    Mapping[str, Any],
                    await asyncio.to_thread(client.list_objects_v2, **kwargs),
                )
            except Exception as exc:
                raise ConnectorError(
                    "S3_ERROR", "The object storage request failed.", retryable=True
                ) from exc

        try:
            response = await self.retry_policy.run(list_once)
        finally:
            client.close()
        objects = cast(list[Mapping[str, Any]], response.get("Contents", []))
        records: list[Mapping[str, object]] = [
            {
                "key": item["Key"],
                "size": item["Size"],
                "etag": str(item["ETag"]).strip('"'),
                "last_modified": item["LastModified"].isoformat()
                if isinstance(item.get("LastModified"), datetime)
                else None,
            }
            for item in objects
        ]
        if len(records) > kwargs["MaxKeys"]:
            raise ConnectorError(
                "S3_INVALID_PAGE", "Object listing exceeded the requested page size."
            )
        for record in records:
            key = record["key"]
            if not isinstance(key, str) or not key or not key.startswith(self.config.prefix):
                raise ConnectorError(
                    "S3_PREFIX_MISMATCH",
                    "Object listing returned a key outside the configured prefix.",
                )
        next_checkpoint: dict[str, object] = {}
        if response.get("IsTruncated"):
            next_token = response.get("NextContinuationToken")
            if not isinstance(next_token, str) or not next_token:
                raise ConnectorError(
                    "S3_INVALID_PAGE",
                    "Truncated object listing did not provide a continuation token.",
                )
            if next_token == token:
                raise ConnectorError("PAGINATION_LOOP", "S3 repeated a continuation token.")
            next_checkpoint["continuation_token"] = next_token
        return records, next_checkpoint, bool(next_checkpoint)

    async def test_connection(self) -> ConnectorResult:
        await self._validate_endpoint()
        client = self._client()

        async def head_bucket() -> None:
            try:
                await asyncio.to_thread(client.head_bucket, Bucket=self.config.bucket)
            except Exception as exc:
                raise ConnectorError(
                    "CONNECTION_FAILED",
                    "The object storage bucket is unavailable.",
                    retryable=True,
                ) from exc

        try:
            await self.retry_policy.run(head_bucket)
        finally:
            client.close()
        return ConnectorResult(())

    async def discover(self) -> tuple[StreamDefinition, ...]:
        records, _, _ = await self._list({})
        fields = (
            FieldDefinition("key", "string", False),
            FieldDefinition("size", "integer", False),
            FieldDefinition("etag", "string"),
            FieldDefinition("last_modified", "string"),
        )
        return (
            StreamDefinition(
                self.config.prefix or self.config.bucket,
                fields,
                ("key",),
                "last_modified",
                {"sample_count": len(records)},
            ),
        )

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream
        records, checkpoint, has_more = await self._list({})
        return ConnectorResult(tuple(records[:limit]), checkpoint, has_more)

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        await self._validate_endpoint()
        client = self._client()
        checkpoint = dict(context.checkpoint)
        initial_token = checkpoint.get("continuation_token")
        seen_tokens: set[str] = {initial_token} if isinstance(initial_token, str) else set()
        emitted = 0
        try:
            while context.limit is None or emitted < context.limit:
                if context.cancellation_requested:
                    raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
                records, next_checkpoint, has_more = await self._list(checkpoint, max_keys=1)
                next_token = next_checkpoint.get("continuation_token")
                if isinstance(next_token, str):
                    if next_token in seen_tokens:
                        raise ConnectorError("PAGINATION_LOOP", "S3 repeated a continuation token.")
                    seen_tokens.add(next_token)
                if not records:
                    if not has_more:
                        return
                    checkpoint = next_checkpoint
                    continue
                materialized: list[Mapping[str, object]] = []
                for record in records:
                    object_key = str(record["key"])

                    async def read_object(key: str = object_key) -> bytes:
                        body: Any = None
                        try:
                            response = await asyncio.to_thread(
                                client.get_object,
                                Bucket=self.config.bucket,
                                Key=key,
                            )
                            body = response["Body"]
                            return await asyncio.to_thread(body.read, MAX_S3_OBJECT_BYTES + 1)
                        except Exception as exc:
                            raise ConnectorError(
                                "S3_READ_FAILED",
                                "An object could not be read.",
                                retryable=True,
                            ) from exc
                        finally:
                            if body is not None:
                                await asyncio.to_thread(body.close)

                    body = await self.retry_policy.run(read_object)
                    if len(body) > MAX_S3_OBJECT_BYTES:
                        raise ConnectorError(
                            "S3_OBJECT_TOO_LARGE",
                            "Object exceeds the 16 MiB ingestion limit.",
                        )
                    materialized.append(
                        {**record, "content_base64": base64.b64encode(body).decode("ascii")}
                    )
                emitted += len(materialized)
                yield ConnectorResult(
                    tuple(materialized),
                    next_checkpoint,
                    has_more and (context.limit is None or emitted < context.limit),
                )
                if not has_more:
                    return
                checkpoint = next_checkpoint
        finally:
            client.close()
