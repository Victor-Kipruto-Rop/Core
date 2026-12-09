from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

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
