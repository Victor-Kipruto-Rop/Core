from __future__ import annotations

from collections.abc import AsyncIterator, Mapping
from typing import Any, cast
from urllib.parse import urljoin

import httpx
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
from .primitives import AsyncRateLimiter, RetryPolicy, paged_extract
from .security import validate_remote_url


class HttpConfig(ConnectorConfig):
    endpoint: str = Field(min_length=8, max_length=2048)
    timeout_seconds: float = Field(default=20, gt=0, le=120)
    requests_per_second: float = Field(default=5, gt=0, le=100)


MAX_HTTP_RESPONSE_BYTES = 20 * 1024 * 1024


def _headers(credential: Mapping[str, Any], accept: str = "application/json") -> dict[str, str]:
    result = {"Accept": accept}
    token = credential.get("token") or credential.get("access_token")
    api_key = credential.get("api_key")
    if isinstance(token, str):
        result["Authorization"] = f"Bearer {token}"
    if isinstance(api_key, str):
        result["X-API-Key"] = api_key
    username, password = credential.get("username"), credential.get("password")
    if isinstance(username, str) and isinstance(password, str):
        import base64

        encoded = base64.b64encode(f"{username}:{password}".encode()).decode("ascii")
        result["Authorization"] = f"Basic {encoded}"
    return result


def _raise_http_error(response: httpx.Response) -> None:
    if response.status_code == 429 or response.status_code >= 500:
        raise ConnectorError(
            "HTTP_UPSTREAM_ERROR",
            f"The source returned HTTP {response.status_code}.",
            retryable=True,
            status_code=response.status_code,
        )
    if response.is_error:
        raise ConnectorError(
            "HTTP_UPSTREAM_ERROR",
            f"The source returned HTTP {response.status_code}.",
            status_code=response.status_code,
        )


async def _read_limited_response(response: httpx.Response) -> bytes:
    content_length = response.headers.get("content-length")
    if (
        content_length is not None
        and content_length.isdecimal()
        and int(content_length) > MAX_HTTP_RESPONSE_BYTES
    ):
        raise ConnectorError("RESPONSE_TOO_LARGE", "The source response exceeds 20 MiB.")
    content = bytearray()
    async for chunk in response.aiter_bytes():
        content.extend(chunk)
        if len(content) > MAX_HTTP_RESPONSE_BYTES:
            raise ConnectorError("RESPONSE_TOO_LARGE", "The source response exceeds 20 MiB.")
    return bytes(content)


def _json_records(payload: Any) -> list[Mapping[str, object]]:
    if isinstance(payload, list):
        values = cast(list[object], payload)
        return [cast(Mapping[str, object], row) for row in values if isinstance(row, Mapping)]
    if isinstance(payload, Mapping):
        response_data = cast(Mapping[str, Any], payload)
        for key in ("data", "results", "items", "records"):
            candidate = response_data.get(key)
            if isinstance(candidate, list):
                values = cast(list[object], candidate)
                return [
                    cast(Mapping[str, object], row) for row in values if isinstance(row, Mapping)
                ]
        return [cast(Mapping[str, object], response_data)]
    return []


class RestApiConfig(HttpConfig):
    method: str = Field(default="GET", pattern="^(GET|POST)$")
    path: str = ""
    params: dict[str, str | int | float | bool] = Field(default_factory=dict)
    page_size: int = Field(default=100, ge=1, le=1000)
    data_path: str | None = None
    next_url_field: str | None = None
    next_cursor_field: str | None = None
    cursor_parameter: str = "cursor"


class RestApiConnector(BaseConnector[RestApiConfig]):
    key = "rest-api"
    name = "REST API"
    category = "api"
    config_model = RestApiConfig
    capabilities = ConnectorCapabilities(incremental=False, pagination=True)

    def __init__(
        self,
        config: Mapping[str, Any],
        credential: Mapping[str, Any] | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        super().__init__(config, credential)
        self.rate_limiter = AsyncRateLimiter(self.config.requests_per_second)
        self.retry_policy = RetryPolicy(attempts=3 if self.config.method == "GET" else 1)
        self.transport = transport

    def _url(self) -> str:
        return urljoin(self.config.endpoint.rstrip("/") + "/", self.config.path.lstrip("/"))

    async def _fetch(self, checkpoint: Mapping[str, object]) -> ConnectorResult:
        url = str(checkpoint.get("url") or self._url())
        await validate_remote_url(url, allow_private=httpx_allow_private())
        params = dict(self.config.params)
        params["limit"] = self.config.page_size
        if checkpoint.get("cursor") is not None:
            params[self.config.cursor_parameter] = str(checkpoint["cursor"])
        async with httpx.AsyncClient(
            timeout=self.config.timeout_seconds,
            follow_redirects=False,
            trust_env=False,
            transport=self.transport,
            headers=_headers(self.credential),
        ) as client:
            response = await self.retry_policy.run(lambda: self._request(client, url, params))
        try:
            payload: Any = response.json()
        except ValueError as exc:
            raise ConnectorError(
                "INVALID_RESPONSE", "The source response was not valid JSON."
            ) from exc
        envelope = payload
        if self.config.data_path:
            for segment in self.config.data_path.split("."):
                if not isinstance(payload, Mapping):
                    payload = None
                    break
                payload = cast(Mapping[str, Any], payload).get(segment)
        records = _json_records(payload)
        next_checkpoint: dict[str, Any] = {}
        has_more = False
        if isinstance(envelope, Mapping):
            envelope_data = cast(Mapping[str, Any], envelope)
            if self.config.next_url_field and envelope_data.get(self.config.next_url_field):
                next_checkpoint["url"] = urljoin(
                    url,
                    str(envelope_data[self.config.next_url_field]),
                )
                has_more = True
            if (
                self.config.next_cursor_field
                and envelope_data.get(self.config.next_cursor_field) is not None
            ):
                next_checkpoint["cursor"] = envelope_data[self.config.next_cursor_field]
                has_more = True
        return ConnectorResult(tuple(records), next_checkpoint, has_more)

    async def _request(
        self,
        client: httpx.AsyncClient,
        url: str,
        params: Mapping[str, Any],
    ) -> httpx.Response:
        await self.rate_limiter.acquire()
        try:
            async with client.stream(self.config.method, url, params=params) as response:
                _raise_http_error(response)
                content = await _read_limited_response(response)
                return httpx.Response(
                    response.status_code,
                    headers=response.headers,
                    content=content,
                    request=response.request,
                )
        except httpx.TimeoutException as exc:
            raise ConnectorError(
                "TIMEOUT", "The source request timed out.", retryable=True
            ) from exc
        except httpx.NetworkError as exc:
            raise ConnectorError(
                "CONNECTION_FAILED", "The source could not be reached.", retryable=True
            ) from exc

    async def test_connection(self) -> ConnectorResult:
        await validate_remote_url(self._url(), allow_private=httpx_allow_private())
        response = await self._fetch({})
        return ConnectorResult(response.records[:1])

    async def discover(self) -> tuple[StreamDefinition, ...]:
        result = await self._fetch({})
        sample: Mapping[str, object] | None = result.records[0] if result.records else None
        fields = tuple(
            FieldDefinition(str(name), _infer_type(value))
            for name, value in (sample.items() if sample is not None else ())
        )
        return (StreamDefinition(self.config.path or "default", fields),)

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream
        result = await self._fetch({})
        return ConnectorResult(result.records[:limit], result.next_checkpoint, result.has_more)

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        async for result in paged_extract(self._fetch, context):
            yield result


class GraphqlConfig(HttpConfig):
    query: str = Field(min_length=1, max_length=100_000)
    root_field: str = Field(min_length=1, max_length=128)
    variables: dict[str, Any] = Field(default_factory=dict)
    cursor_variable: str | None = None
    next_cursor_path: str | None = None


class GraphqlConnector(BaseConnector[GraphqlConfig]):
    key = "graphql"
    name = "GraphQL"
    category = "api"
    config_model = GraphqlConfig
    capabilities = ConnectorCapabilities(incremental=False, pagination=True)

    def __init__(
        self,
        config: Mapping[str, Any],
        credential: Mapping[str, Any] | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        super().__init__(config, credential)
        self.rate_limiter = AsyncRateLimiter(self.config.requests_per_second)
        self.retry_policy = RetryPolicy()
        self.transport = transport

    async def _fetch(self, checkpoint: Mapping[str, object]) -> ConnectorResult:
        await validate_remote_url(self.config.endpoint, allow_private=httpx_allow_private())
        variables = dict(self.config.variables)
        if self.config.cursor_variable and checkpoint.get("cursor") is not None:
            variables[self.config.cursor_variable] = checkpoint["cursor"]
        async with httpx.AsyncClient(
            timeout=self.config.timeout_seconds,
            follow_redirects=False,
            trust_env=False,
            transport=self.transport,
            headers={**_headers(self.credential), "Content-Type": "application/json"},
        ) as client:
            response = await self.retry_policy.run(lambda: self._request(client, variables))
        try:
            payload: Any = response.json()
        except ValueError as exc:
            raise ConnectorError(
                "INVALID_RESPONSE", "The source response was not valid JSON."
            ) from exc
        if not isinstance(payload, Mapping) or cast(Mapping[str, Any], payload).get("errors"):
            raise ConnectorError("GRAPHQL_ERROR", "The GraphQL source returned an operation error.")
        payload_data = cast(Mapping[str, Any], payload)
        data: Any = payload_data.get("data")
        node: Any = data
        for part in self.config.root_field.split("."):
            node = cast(Mapping[str, Any], node).get(part) if isinstance(node, Mapping) else None
        records = _json_records(node)
        next_checkpoint: dict[str, Any] = {}
        if self.config.next_cursor_path and isinstance(node, Mapping):
            cursor: Any = cast(Mapping[str, Any], node)
            for part in self.config.next_cursor_path.split("."):
                cursor = (
                    cast(Mapping[str, Any], cursor).get(part)
                    if isinstance(cursor, Mapping)
                    else None
                )
            if cursor is not None:
                next_checkpoint["cursor"] = cursor
        return ConnectorResult(tuple(records), next_checkpoint, bool(next_checkpoint))

    async def _request(
        self,
        client: httpx.AsyncClient,
        variables: Mapping[str, Any],
    ) -> httpx.Response:
        await self.rate_limiter.acquire()
        try:
            async with client.stream(
                "POST",
                self.config.endpoint,
                json={"query": self.config.query, "variables": variables},
            ) as response:
                _raise_http_error(response)
                content = await _read_limited_response(response)
                return httpx.Response(
                    response.status_code,
                    headers=response.headers,
                    content=content,
                    request=response.request,
                )
        except httpx.TimeoutException as exc:
            raise ConnectorError(
                "TIMEOUT", "The source request timed out.", retryable=True
            ) from exc
        except httpx.NetworkError as exc:
            raise ConnectorError(
                "CONNECTION_FAILED", "The source could not be reached.", retryable=True
            ) from exc

    async def test_connection(self) -> ConnectorResult:
        result = await self._fetch({})
        return ConnectorResult(result.records[:1])

    async def discover(self) -> tuple[StreamDefinition, ...]:
        result = await self._fetch({})
        sample: Mapping[str, object] | None = result.records[0] if result.records else None
        fields = tuple(
            FieldDefinition(str(name), _infer_type(value))
            for name, value in (sample.items() if sample is not None else ())
        )
        return (StreamDefinition(self.config.root_field, fields),)

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream
        result = await self._fetch({})
        return ConnectorResult(result.records[:limit], result.next_checkpoint, result.has_more)

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        async for result in paged_extract(self._fetch, context):
            yield result


def _infer_type(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, Mapping):
        return "object"
    if isinstance(value, list):
        return "array"
    return "string"


def httpx_allow_private() -> bool:
    from platform_shared import get_settings

    return get_settings().app_env == "testing"
