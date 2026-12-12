import json
from collections.abc import Mapping
from datetime import datetime
from typing import cast
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .common import ORMModel


class ConnectorResponse(ORMModel):
    id: UUID
    key: str
    name: str
    description: str | None
    category: str
    version: str
    configuration_schema: dict[str, object]
    capabilities: dict[str, object]
    status: str
    created_at: datetime


class DataSourceCreate(BaseModel):
    connector_id: UUID
    credential_id: UUID | None = None
    name: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    configuration: dict[str, object] = Field(default_factory=dict)
    sync_mode: str = Field(
        default="full_refresh", pattern=r"^(full_refresh|incremental|streaming)$"
    )

    @model_validator(mode="after")
    def reject_inline_secrets(self) -> "DataSourceCreate":
        if _contains_secret_key(self.configuration):
            raise ValueError("Credentials must be referenced through credential_id.")
        return self


class DataSourceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    configuration: dict[str, object] | None = None
    sync_mode: str | None = Field(default=None, pattern=r"^(full_refresh|incremental|streaming)$")
    status: str | None = Field(default=None, pattern=r"^(draft|active|paused|disabled|error)$")

    @model_validator(mode="after")
    def reject_inline_secrets(self) -> "DataSourceUpdate":
        if self.configuration is not None and _contains_secret_key(self.configuration):
            raise ValueError("Credentials must be referenced through credential_id.")
        return self


class DataSourceResponse(ORMModel):
    id: UUID
    workspace_id: UUID
    connector_id: UUID
    credential_id: UUID | None
    name: str
    description: str | None
    configuration: dict[str, object]
    sync_mode: str
    status: str
    created_at: datetime
    updated_at: datetime


class PipelineCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=1000)


class PipelineUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=1000)


class PipelineResponse(ORMModel):
    id: UUID
    workspace_id: UUID
    name: str
    description: str | None
    status: str
    current_version_id: UUID | None
    published_version_id: UUID | None
    created_at: datetime
    updated_at: datetime


class PipelineDefinitionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    definition: dict[str, object]

    @model_validator(mode="after")
    def reject_oversized_or_secret_definitions(self) -> "PipelineDefinitionPayload":
        encoded = json.dumps(self.definition, separators=(",", ":"), allow_nan=False)
        if len(encoded.encode("utf-8")) > 262_144:
            raise ValueError("Pipeline definitions must not exceed 256 KiB.")
        if _contains_secret_key(self.definition):
            raise ValueError("Pipeline definitions must reference stored credentials.")
        return self


class PipelineVersionCreate(PipelineDefinitionPayload):
    change_description: str | None = Field(default=None, max_length=1000)


class PipelineDraftWrite(PipelineDefinitionPayload):
    expected_revision: int = Field(ge=0)


class PipelineVersionResponse(ORMModel):
    id: UUID
    workspace_id: UUID
    pipeline_id: UUID
    version_number: int
    definition: dict[str, object]
    configuration_hash: str
    change_description: str | None
    created_at: datetime
    published_at: datetime | None


def _contains_secret_key(value: object) -> bool:
    if isinstance(value, Mapping):
        mapping = cast(Mapping[str, object], value)
        sensitive_parts = ("password", "secret", "token", "authorization", "api_key")
        return any(
            any(part in key.lower() for part in sensitive_parts) or _contains_secret_key(item)
            for key, item in mapping.items()
        )
    if isinstance(value, list):
        return any(_contains_secret_key(item) for item in cast(list[object], value))
    return False
