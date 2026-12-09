import uuid
from datetime import datetime

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class Connector(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "connectors"
    __table_args__ = (
        CheckConstraint(
            "category IN ('api','database','file','document','cloud_storage','streaming','custom')",
            name="ck_connector_category",
        ),
        Index("ix_connector_category_status", "category", "status"),
    )
    key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    version: Mapped[str] = mapped_column(String(32), default="1", nullable=False)
    configuration_schema: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    capabilities: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(32), default="planned", nullable=False)


class Credential(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "credentials"
    __table_args__ = (Index("ix_credentials_workspace_status", "workspace_id", "status"),)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    credential_type: Mapped[str] = mapped_column(String(64), nullable=False)
    secret_reference: Mapped[str] = mapped_column(String(500), nullable=False)
    encryption_key_version: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DataSource(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "data_sources"
    __table_args__ = (
        Index("ix_data_source_workspace_status", "workspace_id", "status"),
        Index("ix_data_source_workspace_name", "workspace_id", "name"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    connector_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("connectors.id", ondelete="RESTRICT"),
        nullable=False,
    )
    credential_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("credentials.id", ondelete="RESTRICT"),
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    configuration: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    sync_mode: Mapped[str] = mapped_column(String(32), default="full_refresh", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    schema_metadata: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    last_connection_test_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_successful_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
