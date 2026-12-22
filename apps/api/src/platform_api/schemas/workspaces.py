from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from ..rag.connection import WorkspaceAISelection, WorkspaceProvider
from .common import ORMModel


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    slug: str = Field(min_length=2, max_length=100, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    description: str | None = Field(default=None, max_length=1000)
    settings: dict[str, object] = Field(default_factory=dict)


class WorkspaceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=1000)
    status: str | None = Field(default=None, pattern=r"^(active|suspended|archived)$")
    settings: dict[str, object] | None = None


class WorkspaceResponse(ORMModel):
    id: UUID
    name: str
    slug: str
    description: str | None
    status: str
    settings: dict[str, object]
    created_at: datetime
    updated_at: datetime


class WorkspaceOnboardingPreferences(BaseModel):
    default_sync_mode: Literal["full_refresh", "incremental", "streaming"] = "full_refresh"


class WorkspaceSetupState(BaseModel):
    preferences: WorkspaceOnboardingPreferences = Field(
        default_factory=WorkspaceOnboardingPreferences
    )
    preferences_completed: bool = False
    ai_workspace_only: bool = False
    ai_selection: WorkspaceAISelection | None = None
    team_status: Literal["not_started", "invited", "skipped"] = "not_started"
    source_status: Literal["not_started", "pending", "connected", "skipped"] = "not_started"
    source_id: UUID | None = None

    @model_validator(mode="after")
    def validate_source_state(self) -> "WorkspaceSetupState":
        if self.source_status in {"pending", "connected"} and self.source_id is None:
            raise ValueError("A source ID is required for an active source setup.")
        if self.source_status in {"not_started", "skipped"} and self.source_id is not None:
            raise ValueError("A source ID is only valid for an active source setup.")
        return self


class WorkspaceOnboardingStepUpdate(BaseModel):
    step: Literal["team", "source"]
    status: Literal["invited", "pending", "connected", "skipped"]
    source_id: UUID | None = None

    @model_validator(mode="after")
    def validate_step_status(self) -> "WorkspaceOnboardingStepUpdate":
        if self.step == "team":
            if self.status not in {"invited", "skipped"} or self.source_id is not None:
                raise ValueError("Team setup can only be marked invited or skipped.")
        elif self.status in {"pending", "connected"}:
            if self.source_id is None:
                raise ValueError("A source ID is required for source setup.")
        elif self.status != "skipped" or self.source_id is not None:
            raise ValueError("Source setup can only be marked connected, pending, or skipped.")
        return self


class WorkspaceAIConnectionStatus(BaseModel):
    provider: WorkspaceProvider
    model: str
    verified_at: datetime


class WorkspaceOnboardingStateResponse(BaseModel):
    is_owner: bool
    ai_connection_enabled: bool = False
    ai_connection: WorkspaceAIConnectionStatus | None = None
    preferences: WorkspaceOnboardingPreferences
    preferences_completed: bool
    team_status: Literal["not_started", "invited", "skipped"]
    source_status: Literal["not_started", "pending", "connected", "skipped"]
    source_id: UUID | None


class WorkspaceReadinessBlocker(BaseModel):
    step: Literal["profile", "membership", "preferences", "team", "source"]
    message: str


class WorkspaceReadinessResponse(BaseModel):
    ready: bool
    blockers: list[WorkspaceReadinessBlocker]
