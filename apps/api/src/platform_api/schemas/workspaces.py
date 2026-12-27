from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, Field, model_validator

from ..rag.connection import WorkspaceAISelection, WorkspaceProvider
from .common import ORMModel


class OrganizationProfile(BaseModel):
    organization_name: str = Field(min_length=2, max_length=200)
    legal_name: str | None = Field(default=None, max_length=200)
    website: AnyHttpUrl | None = None
    industry: str | None = Field(default=None, max_length=100)
    size: Literal["1-10", "11-50", "51-200", "201-1000", "1000+"] | None = None


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    slug: str = Field(min_length=2, max_length=100, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    description: str | None = Field(default=None, max_length=1000)
    workspace_type: Literal["individual", "organization"] = "individual"
    organization_profile: OrganizationProfile | None = None
    settings: dict[str, object] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_organization_profile(self) -> "WorkspaceCreate":
        if (self.workspace_type == "organization") != (self.organization_profile is not None):
            raise ValueError("Organization workspaces require an organization profile.")
        return self


class WorkspaceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=1000)
    organization_profile: OrganizationProfile | None = None
    settings: dict[str, object] | None = None


class WorkspaceStatusUpdate(BaseModel):
    status: Literal["active", "suspended"]


class WorkspaceDeleteRequest(BaseModel):
    confirmation: str = Field(min_length=2, max_length=100)


class WorkspaceOwnershipTransferRequest(BaseModel):
    membership_id: UUID


class WorkspaceLimitsUpdate(BaseModel):
    max_members: int | None = Field(default=None, ge=1, le=10_000)
    monthly_embedding_token_limit: int = Field(ge=1, le=1_000_000_000_000)
    monthly_embedding_budget_micros: int = Field(ge=0, le=1_000_000_000_000)


class WorkspaceResponse(ORMModel):
    id: UUID
    name: str
    slug: str
    description: str | None
    status: str
    workspace_type: Literal["individual", "organization"] = "individual"
    organization_profile: OrganizationProfile | None = None
    settings: dict[str, object]
    created_at: datetime
    updated_at: datetime


class WorkspaceUsageResponse(BaseModel):
    active_members: int
    pending_invitations: int
    data_sources: int
    pipelines: int
    datasets: int
    embedding_tokens_this_month: int
    embedding_cost_micros_this_month: int
    max_members: int | None
    monthly_embedding_token_limit: int
    monthly_embedding_budget_micros: int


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
    step: Literal[
        "profile",
        "membership",
        "preferences",
        "team",
        "project",
        "infrastructure",
        "source",
    ]
    message: str


class WorkspaceReadinessResponse(BaseModel):
    ready: bool
    blockers: list[WorkspaceReadinessBlocker]
