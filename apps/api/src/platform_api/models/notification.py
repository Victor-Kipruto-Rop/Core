"""Persistent, workspace-scoped notification inbox records."""

import uuid
from datetime import datetime, time

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class Notification(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint("outbox_event_id", "user_id", name="uq_notification_outbox_recipient"),
        CheckConstraint(
            "severity IN ('informational', 'warning', 'error', 'critical')",
            name="valid_severity",
        ),
        CheckConstraint("priority BETWEEN 1 AND 5", name="valid_priority"),
        Index(
            "ix_notification_user_workspace_created",
            "user_id",
            "workspace_id",
            "created_at",
        ),
        Index(
            "ix_notification_user_workspace_unread",
            "user_id",
            "workspace_id",
            "read_at",
        ),
        Index(
            "ix_notification_workspace_recipient_created",
            "workspace_id",
            "user_id",
            "archived_at",
            text("created_at DESC"),
        ),
        Index(
            "ix_notification_workspace_recipient_unread",
            "workspace_id",
            "user_id",
            text("created_at DESC"),
            postgresql_where=text("read_at IS NULL AND archived_at IS NULL"),
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    outbox_event_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("outbox_events.id", ondelete="SET NULL")
    )
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    priority: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(String(1000), nullable=False)
    resource_path: Mapped[str | None] = mapped_column(String(500))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class NotificationChannel(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notification_channels"
    __table_args__ = (
        CheckConstraint(
            "channel_type IN ('email', 'slack', 'webhook')",
            name="valid_channel_type",
        ),
        CheckConstraint(
            "availability IN ('unknown', 'available', 'unavailable')",
            name="valid_availability",
        ),
        UniqueConstraint("workspace_id", "name", name="uq_notification_channel_workspace_name"),
        Index("ix_notification_channel_workspace_enabled", "workspace_id", "enabled"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    channel_type: Mapped[str] = mapped_column(String(16), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    configuration: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    encrypted_secret: Mapped[str | None] = mapped_column(Text)
    secret_key_version: Mapped[str | None] = mapped_column(String(32))
    availability: Mapped[str] = mapped_column(String(16), default="unknown", nullable=False)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(200))


class NotificationPreference(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notification_preferences"
    __table_args__ = (
        CheckConstraint(
            "channel_type IN ('in_app', 'email', 'slack', 'webhook')",
            name="valid_channel_type",
        ),
        CheckConstraint(
            "frequency IN ('immediate', 'daily', 'weekly', 'disabled')",
            name="valid_frequency",
        ),
        CheckConstraint(
            "(quiet_hours_start IS NULL AND quiet_hours_end IS NULL) OR "
            "(quiet_hours_start IS NOT NULL AND quiet_hours_end IS NOT NULL)",
            name="complete_quiet_hours",
        ),
        UniqueConstraint(
            "workspace_id",
            "user_id",
            "event_type",
            "channel_type",
            name="uq_notification_preference_scope",
        ),
        Index("ix_notification_preference_user_workspace", "user_id", "workspace_id"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    event_type: Mapped[str] = mapped_column(String(100), default="*", nullable=False)
    channel_type: Mapped[str] = mapped_column(String(16), default="in_app", nullable=False)
    frequency: Mapped[str] = mapped_column(String(16), default="immediate", nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    quiet_hours_start: Mapped[time | None] = mapped_column(Time())
    quiet_hours_end: Mapped[time | None] = mapped_column(Time())


class NotificationDelivery(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notification_deliveries"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'processing', 'accepted', 'failed', 'dead_letter', 'skipped')",
            name="valid_status",
        ),
        CheckConstraint(
            "frequency IN ('immediate', 'daily', 'weekly')",
            name="valid_frequency",
        ),
        CheckConstraint("attempt_count >= 0", name="nonnegative_attempt_count"),
        UniqueConstraint("notification_id", "channel_id", name="uq_notification_channel_delivery"),
        Index("ix_notification_delivery_due", "status", "available_at"),
        Index("ix_notification_delivery_workspace_created", "workspace_id", "created_at"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    notification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False
    )
    channel_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notification_channels.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    channel_type: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    frequency: Mapped[str] = mapped_column(String(16), default="immediate", nullable=False)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider_message_id: Mapped[str | None] = mapped_column(String(255))
    last_error: Mapped[str | None] = mapped_column(String(200))


class NotificationAlertRule(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notification_alert_rules"
    __table_args__ = (
        CheckConstraint(
            "operator IN ('gt', 'gte', 'lt', 'lte', 'eq')",
            name="valid_operator",
        ),
        CheckConstraint(
            "severity IN ('informational', 'warning', 'error', 'critical')",
            name="valid_severity",
        ),
        CheckConstraint("evaluation_interval_seconds BETWEEN 15 AND 3600", name="valid_interval"),
        CheckConstraint("pending_seconds BETWEEN 0 AND 86400", name="valid_pending_period"),
        UniqueConstraint("workspace_id", "name", name="uq_notification_alert_rule_workspace_name"),
        Index("ix_notification_alert_rule_due", "enabled", "next_evaluation_at"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500))
    promql: Mapped[str | None] = mapped_column(String(2000))
    metric_key: Mapped[str | None] = mapped_column(String(120))
    escalation_policy_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notification_escalation_policies.id", ondelete="SET NULL")
    )
    operator: Mapped[str] = mapped_column(String(8), nullable=False)
    threshold: Mapped[float] = mapped_column(Float, nullable=False)
    severity: Mapped[str] = mapped_column(String(16), default="warning", nullable=False)
    evaluation_interval_seconds: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    pending_seconds: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    next_evaluation_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class NotificationAlertRuleEvaluation(Base, UUIDMixin):
    __tablename__ = "notification_alert_rule_evaluations"
    __table_args__ = (
        CheckConstraint("status IN ('ok', 'unavailable')", name="valid_status"),
        Index(
            "ix_notification_rule_evaluation_workspace_rule_time",
            "workspace_id",
            "rule_id",
            "evaluated_at",
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    rule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notification_alert_rules.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    observed_value: Mapped[float | None] = mapped_column(Float)
    condition_met: Mapped[bool | None] = mapped_column(Boolean)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class NotificationAlert(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notification_alerts"
    __table_args__ = (
        CheckConstraint(
            "source IN ('alertmanager', 'prometheus_rule', 'workspace_metric')",
            name="valid_source",
        ),
        CheckConstraint(
            "status IN ('pending', 'firing', 'acknowledged', 'resolved')",
            name="valid_status",
        ),
        CheckConstraint(
            "severity IN ('informational', 'warning', 'error', 'critical')",
            name="valid_severity",
        ),
        UniqueConstraint("source", "fingerprint", name="uq_notification_alert_source_fingerprint"),
        Index("ix_notification_alert_workspace_status", "workspace_id", "status", "started_at"),
    )

    workspace_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE")
    )
    rule_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notification_alert_rules.id", ondelete="SET NULL")
    )
    source: Mapped[str] = mapped_column(String(24), nullable=False)
    fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)
    alert_name: Mapped[str] = mapped_column(String(255), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(String(2000))
    value: Mapped[float | None] = mapped_column(Float)
    labels: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    annotations: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    acknowledged_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    silenced_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    escalated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    escalation_level: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class NotificationEscalationPolicy(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "notification_escalation_policies"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_notification_escalation_workspace_name"),
        Index("ix_notification_escalation_workspace_enabled", "workspace_id", "enabled"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    levels: Mapped[list[dict[str, object]]] = mapped_column(JSON, default=list, nullable=False)
    repeat_interval_seconds: Mapped[int] = mapped_column(Integer, default=3600, nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    quiet_hours_start: Mapped[time | None] = mapped_column(Time())
    quiet_hours_end: Mapped[time | None] = mapped_column(Time())
