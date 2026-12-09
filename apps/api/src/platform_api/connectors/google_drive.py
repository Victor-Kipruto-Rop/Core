from __future__ import annotations

from collections.abc import AsyncIterator, Mapping
from typing import Any, cast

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


class GoogleDriveConfig(ConnectorConfig):
    folder_id: str | None = Field(default=None, max_length=1024)
    mime_types: list[str] = Field(default_factory=list, max_length=100)
    page_size: int = Field(default=100, ge=1, le=1000)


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
            clauses.append(f"'{self.config.folder_id}' in parents")
        for mime_type in self.config.mime_types:
            clauses.append(f"mimeType = '{mime_type.replace(chr(39), chr(92) + chr(39))}'")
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
        emitted = 0
        while context.limit is None or emitted < context.limit:
            if context.cancellation_requested:
                raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
            page_size = self.config.page_size
            if context.limit is not None:
                page_size = min(page_size, context.limit - emitted)
            params: dict[str, Any] = {
                "q": self._query(),
                "pageSize": page_size,
                "fields": "nextPageToken,files(id,name,mimeType,size,modifiedTime)",
            }
            if isinstance(page_token, str):
                params["pageToken"] = page_token
            response = await self._request(token, "files", params)
            payload = cast(Mapping[str, Any], response.json())
            files = cast(list[Mapping[str, object]], payload.get("files", []))
            if not files:
                return
            emitted += len(files)
            next_token = payload.get("nextPageToken")
            checkpoint = {"page_token": next_token} if isinstance(next_token, str) else {}
            yield ConnectorResult(
                tuple(files),
                checkpoint,
                bool(checkpoint) and (context.limit is None or emitted < context.limit),
            )
            if not checkpoint:
                return
            page_token = checkpoint["page_token"]
