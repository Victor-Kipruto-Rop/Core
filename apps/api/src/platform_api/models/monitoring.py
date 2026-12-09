import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class MonitoringIncident(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "monitoring_incidents"
    __table_args__ = (
        UniqueConstraint("source", "fingerprint", name="uq_monitoring_incident_fingerprint"),
        CheckConstraint("status IN ('firing', 'resolved')", name="valid_status"),
        Index(
            "ix_monitoring_incident_workspace_status_started",
            "workspace_id",
            "status",
            "started_at",
        ),
    )
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
    )
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)
    alert_name: Mapped[str] = mapped_column(String(255), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(String(2000))
    labels: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    annotations: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MonitoringAction(Base, UUIDMixin):
    __tablename__ = "monitoring_actions"
    __table_args__ = (
        CheckConstraint(
            "action IN ('acknowledged', 'silenced', 'unsilenced')",
            name="valid_action",
        ),
        Index(
            "ix_monitoring_action_workspace_alert_created",
            "workspace_id",
            "alert_fingerprint",
            "created_at",
        ),
    )
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
    )
    alert_fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)
    alert_name: Mapped[str] = mapped_column(String(255), nullable=False)
    silence_id: Mapped[str | None] = mapped_column(String(128))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
    )
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(String(500))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    request_id: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
