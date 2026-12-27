"""A workspace's explicitly selected, tested provider. Not a Core payment integration."""

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Literal, cast
from uuid import UUID

import httpx
from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.credential_crypto import CredentialCryptoError, decrypt_credential_value
from ..models.auth import CredentialVersion
from ..models.connector import Credential

WorkspaceProvider = Literal["anthropic", "gemini", "openai"]
_MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$")


class ProviderCredentialInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: WorkspaceProvider
    api_key: SecretStr = Field(min_length=10, max_length=1024)


class ProviderSelectionInput(ProviderCredentialInput):
    model: str = Field(min_length=1, max_length=255, pattern=_MODEL_ID.pattern)
    authorize_test_inference: Literal[True]


class WorkspaceAISelection(BaseModel):
    provider: WorkspaceProvider
    model: str = Field(min_length=1, max_length=255, pattern=_MODEL_ID.pattern)
    credential_id: UUID
    verified_at: datetime


@dataclass(frozen=True)
class WorkspaceModel:
    provider: WorkspaceProvider
    model: str
    api_key: str = field(repr=False)


class ProviderConnectionError(Exception):
    pass


async def discover_models(provider: WorkspaceProvider, key: str) -> list[str]:
    """Discover eligible candidate models; only an inference test verifies a selection."""
    if not key.isascii() or not key.strip() or any(char.isspace() for char in key):
        raise ProviderConnectionError("Enter a valid provider API key.")
    if provider == "anthropic":
        url = "https://api.anthropic.com/v1/models"
        headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
        params = {"limit": "100"}
    elif provider == "gemini":
        url = "https://generativelanguage.googleapis.com/v1beta/models"
        headers = {"x-goog-api-key": key}
        params = {"pageSize": "100"}
    else:
        url = "https://api.openai.com/v1/models"
        headers = {"Authorization": f"Bearer {key}"}
        params = {}
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
            response = await client.get(url, headers=headers, params=params)
            if response.status_code in {401, 403}:
                raise ProviderConnectionError("The provider rejected this API key.")
            response.raise_for_status()
            body: object = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderConnectionError("Could not read the model catalog. Try again.") from exc
    if not isinstance(body, dict):
        raise ProviderConnectionError("The provider returned an invalid model catalog.")
    fields = cast(Mapping[str, object], body).get("models" if provider == "gemini" else "data")
    if not isinstance(fields, list):
        raise ProviderConnectionError("The provider returned an invalid model catalog.")
    candidates = set[str]()
    for item in cast(list[object], fields):
        if not isinstance(item, dict):
            continue
        item = cast(Mapping[str, object], item)
        candidate = item.get("name" if provider == "gemini" else "id")
        if not isinstance(candidate, str):
            continue
        if provider == "gemini":
            methods: object = item.get("supportedGenerationMethods")
            if (
                not candidate.startswith("models/gemini-")
                or not isinstance(methods, list)
                or "generateContent" not in methods
            ):
                continue
            candidate = candidate.removeprefix("models/")
        elif provider == "anthropic" and not candidate.startswith("claude-"):
            continue
        elif provider == "openai" and not candidate.startswith(("gpt-", "o3", "o4")):
            continue
        if _MODEL_ID.fullmatch(candidate) and not any(
            marker in candidate.casefold()
            for marker in (
                "audio",
                "realtime",
                "tts",
                "transcribe",
                "embedding",
                "image",
                "deep-research",
                "computer-use",
                "search-preview",
                "codex",
                "deprecated",
                "robotics",
                "native",
            )
        ):
            candidates.add(candidate)
    return sorted(candidates)[:100]


async def active_secret_version(
    session: AsyncSession, workspace_id: UUID, selection: WorkspaceAISelection
) -> CredentialVersion | None:
    return await session.scalar(
        select(CredentialVersion)
        .join(Credential, Credential.id == CredentialVersion.credential_id)
        .where(
            Credential.id == selection.credential_id,
            Credential.workspace_id == workspace_id,
            Credential.credential_type == f"workspace-ai-{selection.provider}",
            Credential.status == "active",
            or_(Credential.expires_at.is_(None), Credential.expires_at > datetime.now(UTC)),
            CredentialVersion.workspace_id == workspace_id,
            CredentialVersion.retired_at.is_(None),
            # A different key cannot silently inherit the previous key's model verification.
            CredentialVersion.version_number == 1,
        )
        .limit(1)
    )


async def load_workspace_model(
    session: AsyncSession, workspace_id: UUID, raw_setup: object
) -> WorkspaceModel | None:
    if raw_setup is None:
        return None
    if not isinstance(raw_setup, dict):
        raise ProviderConnectionError("The workspace AI configuration is invalid.")
    setup = cast(Mapping[str, object], raw_setup)
    raw_selection = setup.get("ai_selection")
    if raw_selection is None:
        if setup.get("ai_workspace_only") is True:
            raise ProviderConnectionError("Connect a verified AI model to use AI answers.")
        return None
    try:
        selection = WorkspaceAISelection.model_validate(raw_selection)
    except ValidationError:
        raise ProviderConnectionError("The workspace AI configuration is invalid.") from None
    version = await active_secret_version(session, workspace_id, selection)
    if version is None or not version.encrypted_payload:
        raise ProviderConnectionError("The verified workspace API key is unavailable.")
    try:
        key = await decrypt_credential_value(
            version.encrypted_payload,
            version.encryption_key_version or "v1",
            workspace_id,
            selection.credential_id,
        )
    except CredentialCryptoError as exc:
        raise ProviderConnectionError("The verified workspace API key is unavailable.") from exc
    if not key:
        raise ProviderConnectionError("The verified workspace API key is unavailable.")
    return WorkspaceModel(selection.provider, selection.model, key)
