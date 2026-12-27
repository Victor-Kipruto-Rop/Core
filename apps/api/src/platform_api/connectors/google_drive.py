from __future__ import annotations

import base64
from collections.abc import AsyncIterator, Mapping
from typing import Any, cast
from urllib.parse import quote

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
from .http import httpx_allow_private
from .primitives import RetryPolicy
from .security import validate_remote_url

GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3"
GOOGLE_OAUTH_ENDPOINT = "https://oauth2.googleapis.com/token"
MAX_DRIVE_FILE_BYTES = 16 * 1024 * 1024
GOOGLE_NATIVE_MIME_PREFIX = "application/vnd.google-apps."


def _drive_query_literal(value: str) -> str:
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


class GoogleDriveConfig(ConnectorConfig):
    folder_id: str | None = Field(default=None, max_length=1024)
    mime_types: list[str] = Field(default_factory=list, max_length=100)
    page_size: int = Field(default=100, ge=1, le=1000)
    include_file_content: bool = False


class GoogleDriveConnector(BaseConnector[GoogleDriveConfig]):
    key = "google-drive"
    name = "Google Drive"
    category = "cloud_storage"
    config_model = GoogleDriveConfig
    capabilities = ConnectorCapabilities(incremental=False, pagination=True, files=True)

    def __init__(
        self,
        config: Mapping[str, Any],
        credential: Mapping[str, Any] | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        super().__init__(config, credential)
        self.retry_policy = RetryPolicy()
        self.transport = transport

    async def _access_token(self) -> str:
        access_token = self.credential.get("access_token")
        if isinstance(access_token, str) and access_token:
            return access_token
        refresh_token = self.credential.get("refresh_token")
        client_id = self.credential.get("client_id")
        client_secret = self.credential.get("client_secret")
        if not all(
            isinstance(value, str) and value
            for value in (
                refresh_token,
                client_id,
                client_secret,
            )
        ):
            raise ConnectorError(
                "CREDENTIAL_REQUIRED",
                "Google Drive credentials require an access token or OAuth refresh token.",
            )
        await validate_remote_url(GOOGLE_OAUTH_ENDPOINT)

        async def refresh_once() -> str:
            async with httpx.AsyncClient(
                timeout=20,
                follow_redirects=False,
                trust_env=False,
                transport=self.transport,
            ) as client:
                response = await client.post(
                    GOOGLE_OAUTH_ENDPOINT,
                    data={
                        "grant_type": "refresh_token",
                        "refresh_token": refresh_token,
                        "client_id": client_id,
                        "client_secret": client_secret,
                    },
                )
            if response.status_code >= 500 or response.status_code == 429:
                raise ConnectorError(
                    "GOOGLE_OAUTH_ERROR",
                    "Google authorization was temporarily unavailable.",
                    retryable=True,
                )
            if response.is_error:
                raise ConnectorError(
                    "GOOGLE_OAUTH_ERROR",
                    "Google rejected the refresh credential.",
                )
            payload = cast(Mapping[str, Any], response.json())
            token = payload.get("access_token")
            if not isinstance(token, str) or not token:
                raise ConnectorError(
                    "GOOGLE_OAUTH_ERROR",
                    "Google did not return an access token.",
                )
            return token

        return await self.retry_policy.run(refresh_once)

    def _query(self) -> str:
        clauses = ["trashed = false"]
        if self.config.folder_id:
            clauses.append(f"{_drive_query_literal(self.config.folder_id)} in parents")
        if self.config.mime_types:
            selected = [
                f"mimeType = {_drive_query_literal(mime_type)}"
                for mime_type in self.config.mime_types
            ]
            clauses.append(f"({' or '.join(selected)})")
        return " and ".join(clauses)

    async def _request(
        self,
        token: str,
        path: str,
        params: Mapping[str, Any],
    ) -> httpx.Response:
        url = f"{GOOGLE_DRIVE_API}/{path.lstrip('/')}"
        await validate_remote_url(url, allow_private=httpx_allow_private())

        async def request_once() -> httpx.Response:
            async with httpx.AsyncClient(
                timeout=30,
                follow_redirects=False,
                trust_env=False,
                transport=self.transport,
            ) as client:
                response = await client.get(
                    url,
                    params=params,
                    headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                )
            if response.status_code in {429} or response.status_code >= 500:
                raise ConnectorError(
                    "GOOGLE_DRIVE_ERROR",
                    "Google Drive was temporarily unavailable.",
                    retryable=True,
                )
            if response.is_error:
                raise ConnectorError(
                    "GOOGLE_DRIVE_ERROR",
                    f"Google Drive returned HTTP {response.status_code}.",
                )
            return response

        return await self.retry_policy.run(request_once)

    async def _download_file(self, token: str, file_id: str) -> bytes:
        url = f"{GOOGLE_DRIVE_API}/files/{quote(file_id, safe='')}"
        await validate_remote_url(url, allow_private=httpx_allow_private())

        async def download_once() -> bytes:
            async with httpx.AsyncClient(
                timeout=30, follow_redirects=False, trust_env=False, transport=self.transport
            ) as client:
                async with client.stream(
                    "GET",
                    url,
                    params={"alt": "media"},
                    headers={"Authorization": f"Bearer {token}"},
                ) as response:
                    if response.status_code == 429 or response.status_code >= 500:
                        raise ConnectorError(
                            "GOOGLE_DRIVE_ERROR",
                            "File download is temporarily unavailable.",
                            retryable=True,
                        )
                    if response.status_code != 200:
                        raise ConnectorError(
                            "GOOGLE_DRIVE_ERROR", "Google Drive did not allow the file download."
                        )
                    body = bytearray()
                    async for chunk in response.aiter_bytes(65536):
                        if len(body) + len(chunk) > MAX_DRIVE_FILE_BYTES:
                            raise ConnectorError(
                                "DRIVE_FILE_TOO_LARGE", "File exceeds the 16 MiB ingestion limit."
                            )
                        body.extend(chunk)
                    return bytes(body)

        return await self.retry_policy.run(download_once)

    async def _include_file_contents(
        self, token: str, files: list[Mapping[str, object]]
    ) -> list[Mapping[str, object]]:
        if not self.config.include_file_content:
            return files
        records: list[Mapping[str, object]] = []
        for file in files:
            mime_type, file_id = file.get("mimeType"), file.get("id")
            if not isinstance(mime_type, str) or not isinstance(file_id, str) or not file_id:
                raise ConnectorError("GOOGLE_DRIVE_ERROR", "File metadata was incomplete.")
            if mime_type.startswith(GOOGLE_NATIVE_MIME_PREFIX):
                records.append({**file, "content_state": "metadata_only"})
                continue
            capabilities = file.get("capabilities")
            if (
                not isinstance(capabilities, dict)
                or cast(dict[object, object], capabilities).get("canDownload") is not True
            ):
                records.append({**file, "content_state": "download_not_allowed"})
                continue
            body = await self._download_file(token, file_id)
            records.append(
                {
                    **file,
                    "content_state": "downloaded",
                    "content_base64": base64.b64encode(body).decode("ascii"),
                }
            )
        return records

    async def test_connection(self) -> ConnectorResult:
        token = await self._access_token()
        await self._request(
            token,
            "files",
            {
                "q": self._query(),
                "pageSize": 1,
                "fields": "files(id,name,mimeType,size,modifiedTime)",
            },
        )
        return ConnectorResult(())

    async def discover(self) -> tuple[StreamDefinition, ...]:
        fields = (
            FieldDefinition("id", "string", False),
            FieldDefinition("name", "string", False),
            FieldDefinition("mimeType", "string"),
            FieldDefinition("size", "integer"),
            FieldDefinition("modifiedTime", "string"),
        )
        return (
            StreamDefinition(
                self.config.folder_id or "drive",
                fields,
                ("id",),
                "modifiedTime",
            ),
        )

    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        del stream
        token = await self._access_token()
        response = await self._request(
            token,
            "files",
            {
                "q": self._query(),
                "pageSize": min(limit, self.config.page_size),
                "fields": "nextPageToken,files(id,name,mimeType,size,modifiedTime)",
            },
        )
        payload = cast(Mapping[str, Any], response.json())
        files = cast(list[Mapping[str, object]], payload.get("files", []))
        checkpoint: dict[str, object] = {}
        if isinstance(payload.get("nextPageToken"), str):
            checkpoint["page_token"] = payload["nextPageToken"]
        return ConnectorResult(tuple(files[:limit]), checkpoint, bool(checkpoint))

    async def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        token = await self._access_token()
        page_token = context.checkpoint.get("page_token")
        seen_tokens: set[str] = {page_token} if isinstance(page_token, str) else set()
        emitted = 0
        while context.limit is None or emitted < context.limit:
            if context.cancellation_requested:
                raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
            page_size = self.config.page_size
            if self.config.include_file_content:
                page_size = 1
            if context.limit is not None:
                page_size = min(page_size, context.limit - emitted)
            fields = "id,name,mimeType,size,modifiedTime"
            if self.config.include_file_content:
                fields += ",capabilities(canDownload)"
            params: dict[str, Any] = {
                "q": self._query(),
                "pageSize": page_size,
                "fields": f"nextPageToken,files({fields})",
            }
            if isinstance(page_token, str):
                params["pageToken"] = page_token
            response = await self._request(token, "files", params)
            payload = cast(Mapping[str, Any], response.json())
            files = cast(list[Mapping[str, object]], payload.get("files", []))
            next_token = payload.get("nextPageToken")
            if isinstance(next_token, str) and next_token:
                if next_token in seen_tokens:
                    raise ConnectorError(
                        "PAGINATION_LOOP", "Google Drive repeated a continuation token."
                    )
                seen_tokens.add(next_token)
                checkpoint: dict[str, object] = {"page_token": next_token}
            else:
                checkpoint = {}
            if not files:
                # Drive can return an empty page before reaching the end of a listing.
                if not checkpoint:
                    return
                page_token = checkpoint["page_token"]
                continue
            emitted += len(files)
            materialized = await self._include_file_contents(token, files)
            yield ConnectorResult(
                tuple(materialized),
                checkpoint,
                bool(checkpoint) and (context.limit is None or emitted < context.limit),
            )
            if not checkpoint:
                return
            page_token = checkpoint["page_token"]
