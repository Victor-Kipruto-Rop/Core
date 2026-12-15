import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class Project(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "projects"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_project_workspace_name"),
        Index("ix_project_workspace_created", "workspace_id", "created_at"),
        CheckConstraint("status IN ('active', 'archived')", name="valid_project_status"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
    )
    status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ProjectMember(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "project_members"
    __table_args__ = (
        UniqueConstraint("project_id", "membership_id", name="uq_project_member_membership"),
        CheckConstraint(
            "role IN ('admin', 'editor', 'viewer')",
            name="valid_project_member_role",
        ),
        Index("ix_project_member_project", "project_id"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
    )
    membership_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspace_memberships.id", ondelete="CASCADE"),
        nullable=False,
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    granted_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
    )


class ProjectEnvironment(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "project_environments"
    __table_args__ = (
        UniqueConstraint("project_id", "name", name="uq_project_environment_name"),
        CheckConstraint(
            "name IN ('development', 'staging', 'production')",
            name="valid_project_environment_name",
        ),
        CheckConstraint(
            "cpu_millis IS NULL OR cpu_millis BETWEEN 1 AND 64000", name="valid_env_cpu"
        ),
        CheckConstraint(
            "memory_mb IS NULL OR memory_mb BETWEEN 1 AND 1048576", name="valid_env_memory"
        ),
        CheckConstraint(
            "storage_mb IS NULL OR storage_mb BETWEEN 1 AND 10485760", name="valid_env_storage"
        ),
        CheckConstraint(
            "max_concurrent_runs IS NULL OR max_concurrent_runs BETWEEN 1 AND 1000",
            name="valid_env_concurrency",
        ),
        Index("ix_project_environment_project", "project_id"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(16), nullable=False)
    configuration: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    cpu_millis: Mapped[int | None] = mapped_column(Integer)
    memory_mb: Mapped[int | None] = mapped_column(Integer)
    storage_mb: Mapped[int | None] = mapped_column(Integer)
    max_concurrent_runs: Mapped[int | None] = mapped_column(Integer)


class ProjectEnvironmentVariable(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "project_environment_variables"
    __table_args__ = (
        UniqueConstraint("environment_id", "name", name="uq_project_environment_variable"),
        Index("ix_project_environment_variable_environment", "environment_id"),
    )

    environment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("project_environments.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    encrypted_value: Mapped[str] = mapped_column(Text, nullable=False)
    encryption_key_version: Mapped[str] = mapped_column(String(64), nullable=False)
