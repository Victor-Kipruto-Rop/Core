import re
from datetime import datetime
from typing import Literal, TypeGuard, cast
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

from .common import ORMModel

SENSITIVE_CONFIG_KEY = re.compile(
    r"(secret|password|token|credential|private.?key|api.?key)",
    re.IGNORECASE,
)


def _is_string_keyed_object(value: object) -> TypeGuard[dict[str, object]]:
    if not isinstance(value, dict):
        return False
    object_entries = cast(dict[object, object], value)
    return all(isinstance(key, str) for key in object_entries)


def _is_object_list(value: object) -> TypeGuard[list[object]]:
    return isinstance(value, list)


class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=1000)


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=1000)


class ProjectResponse(ORMModel):
    id: UUID
    workspace_id: UUID
    name: str
    description: str | None
    created_by: UUID | None
    status: Literal["active", "archived"]
    archived_at: datetime | None
    access_role: Literal["admin", "editor", "viewer"] | None = None
    created_at: datetime
    updated_at: datetime


class ProjectEnvironmentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    configuration: dict[str, object] | None = None
    cpu_millis: int | None = Field(default=None, ge=1, le=64000)
    memory_mb: int | None = Field(default=None, ge=1, le=1048576)
    storage_mb: int | None = Field(default=None, ge=1, le=10485760)
    max_concurrent_runs: int | None = Field(default=None, ge=1, le=1000)

    @field_validator("configuration")
    @classmethod
    def reject_secret_configuration_keys(
        cls,
        configuration: dict[str, object] | None,
    ) -> dict[str, object] | None:
        def contains_sensitive_key(value: object) -> bool:
            if _is_string_keyed_object(value):
                return any(
                    SENSITIVE_CONFIG_KEY.search(key) is not None or contains_sensitive_key(child)
                    for key, child in value.items()
                )
            if _is_object_list(value):
                return any(contains_sensitive_key(child) for child in value)
            return False

        if configuration is not None and contains_sensitive_key(configuration):
            raise ValueError("Secrets must be stored as encrypted environment variables.")
        return configuration


class ProjectEnvironmentResponse(ORMModel):
    id: UUID
    project_id: UUID
    name: Literal["development", "staging", "production"]
    configuration: dict[str, object]
    cpu_millis: int | None
    memory_mb: int | None
    storage_mb: int | None
    max_concurrent_runs: int | None
    created_at: datetime
    updated_at: datetime


class EnvironmentVariableSet(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: SecretStr = Field(min_length=1, max_length=8192)


class EnvironmentVariableResponse(BaseModel):
    name: str
    configured: Literal[True] = True
    updated_at: datetime


class ProjectMemberCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    membership_id: UUID
    role: Literal["admin", "editor", "viewer"]


class ProjectMemberResponse(BaseModel):
    membership_id: UUID
    user_id: UUID
    email: str
    display_name: str
    role: Literal["admin", "editor", "viewer"]
