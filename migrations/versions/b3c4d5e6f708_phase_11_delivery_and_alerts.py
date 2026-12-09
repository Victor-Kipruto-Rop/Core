"""Add notification channels, delivery, preferences, and alert management.

Revision ID: b3c4d5e6f708
Revises: ab12cd34ef56
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b3c4d5e6f708"
down_revision: str | None = "ab12cd34ef56"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "notifications",
        sa.Column("priority", sa.Integer(), server_default="3", nullable=False),
    )
    op.create_check_constraint(
        "ck_notifications_valid_priority",
        "notifications",
        "priority BETWEEN 1 AND 5",
    )

    op.create_table(
        "notification_channels",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("channel_type", sa.String(length=16), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("configuration", sa.JSON(), nullable=False),
        sa.Column("encrypted_secret", sa.Text(), nullable=True),
        sa.Column("secret_key_version", sa.String(length=32), nullable=True),
        sa.Column("availability", sa.String(length=16), nullable=False),
        sa.Column("last_tested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.String(length=200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "channel_type IN ('email', 'slack', 'webhook')",
            name="ck_notification_channels_valid_channel_type",
        ),
        sa.CheckConstraint(
            "availability IN ('unknown', 'available', 'unavailable')",
            name="ck_notification_channels_valid_availability",
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workspace_id", "name", name="uq_notification_channel_workspace_name"),
    )
    op.create_index(
        "ix_notification_channel_workspace_enabled",
        "notification_channels",
        ["workspace_id", "enabled"],
    )

    op.create_table(
        "notification_preferences",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("channel_type", sa.String(length=16), nullable=False),
        sa.Column("frequency", sa.String(length=16), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("quiet_hours_start", sa.Time(), nullable=True),
        sa.Column("quiet_hours_end", sa.Time(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "channel_type IN ('in_app', 'email', 'slack', 'webhook')",
            name="ck_notification_preferences_valid_channel_type",
        ),
        sa.CheckConstraint(
            "frequency IN ('immediate', 'daily', 'weekly', 'disabled')",
            name="ck_notification_preferences_valid_frequency",
        ),
        sa.CheckConstraint(
            "(quiet_hours_start IS NULL AND quiet_hours_end IS NULL) OR "
            "(quiet_hours_start IS NOT NULL AND quiet_hours_end IS NOT NULL)",
            name="ck_notification_preferences_complete_quiet_hours",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "user_id",
            "event_type",
            "channel_type",
            name="uq_notification_preference_scope",
        ),
    )
    op.create_index(
        "ix_notification_preference_user_workspace",
        "notification_preferences",
        ["user_id", "workspace_id"],
    )

    op.create_table(
        "notification_deliveries",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("notification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("channel_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("channel_type", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("frequency", sa.String(length=16), nullable=False),
        sa.Column("attempt_count", sa.Integer(), nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("provider_message_id", sa.String(length=255), nullable=True),
        sa.Column("last_error", sa.String(length=200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('pending', 'processing', 'accepted', 'failed', 'dead_letter', 'skipped')",
            name="ck_notification_deliveries_valid_status",
        ),
        sa.CheckConstraint(
            "frequency IN ('immediate', 'daily', 'weekly')",
            name="ck_notification_deliveries_valid_frequency",
        ),
        sa.CheckConstraint(
            "attempt_count >= 0", name="ck_notification_deliveries_nonnegative_attempt_count"
        ),
        sa.ForeignKeyConstraint(["channel_id"], ["notification_channels.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["notification_id"], ["notifications.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "notification_id",
            "channel_id",
            name="uq_notification_channel_delivery",
        ),
    )
    op.create_index(
        "ix_notification_delivery_due",
        "notification_deliveries",
        ["status", "available_at"],
    )
    op.create_index(
        "ix_notification_delivery_workspace_created",
        "notification_deliveries",
        ["workspace_id", "created_at"],
    )

    op.create_table(
        "notification_alert_rules",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("promql", sa.String(length=2000), nullable=False),
        sa.Column("operator", sa.String(length=8), nullable=False),
        sa.Column("threshold", sa.Float(), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("evaluation_interval_seconds", sa.Integer(), nullable=False),
        sa.Column("pending_seconds", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("next_evaluation_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "operator IN ('gt', 'gte', 'lt', 'lte', 'eq')",
            name="ck_notification_alert_rules_valid_operator",
        ),
        sa.CheckConstraint(
            "severity IN ('informational', 'warning', 'error', 'critical')",
            name="ck_notification_alert_rules_valid_severity",
        ),
        sa.CheckConstraint(
            "evaluation_interval_seconds BETWEEN 15 AND 3600",
            name="ck_notification_alert_rules_valid_interval",
        ),
        sa.CheckConstraint(
            "pending_seconds BETWEEN 0 AND 86400",
            name="ck_notification_alert_rules_valid_pending_period",
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "name",
            name="uq_notification_alert_rule_workspace_name",
        ),
    )
    op.create_index(
        "ix_notification_alert_rule_due",
        "notification_alert_rules",
        ["enabled", "next_evaluation_at"],
    )

    op.create_table(
        "notification_alerts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("rule_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("source", sa.String(length=24), nullable=False),
        sa.Column("fingerprint", sa.String(length=128), nullable=False),
        sa.Column("alert_name", sa.String(length=255), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("summary", sa.String(length=500), nullable=False),
        sa.Column("description", sa.String(length=2000), nullable=True),
        sa.Column("value", sa.Float(), nullable=True),
        sa.Column("labels", sa.JSON(), nullable=False),
        sa.Column("annotations", sa.JSON(), nullable=False),
        sa.Column("assigned_to", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("acknowledged_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("silenced_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("escalated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("escalation_level", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "source IN ('alertmanager', 'prometheus_rule')",
            name="ck_notification_alerts_valid_source",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'firing', 'acknowledged', 'resolved')",
            name="ck_notification_alerts_valid_status",
        ),
        sa.CheckConstraint(
            "severity IN ('informational', 'warning', 'error', 'critical')",
            name="ck_notification_alerts_valid_severity",
        ),
        sa.ForeignKeyConstraint(["acknowledged_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["assigned_to"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["rule_id"], ["notification_alert_rules.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "source",
            "fingerprint",
            name="uq_notification_alert_source_fingerprint",
        ),
    )
    op.create_index(
        "ix_notification_alert_workspace_status",
        "notification_alerts",
        ["workspace_id", "status", "started_at"],
    )

    op.create_table(
        "notification_escalation_policies",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("levels", sa.JSON(), nullable=False),
        sa.Column("repeat_interval_seconds", sa.Integer(), nullable=False),
        sa.Column("quiet_hours_start", sa.Time(), nullable=True),
        sa.Column("quiet_hours_end", sa.Time(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "name",
            name="uq_notification_escalation_workspace_name",
        ),
    )
    op.create_index(
        "ix_notification_escalation_workspace_enabled",
        "notification_escalation_policies",
        ["workspace_id", "enabled"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_notification_escalation_workspace_enabled",
        table_name="notification_escalation_policies",
    )
    op.drop_table("notification_escalation_policies")
    op.drop_index(
        "ix_notification_alert_workspace_status",
        table_name="notification_alerts",
    )
    op.drop_table("notification_alerts")
    op.drop_index(
        "ix_notification_alert_rule_due",
        table_name="notification_alert_rules",
    )
    op.drop_table("notification_alert_rules")
    op.drop_index(
        "ix_notification_delivery_workspace_created",
        table_name="notification_deliveries",
    )
    op.drop_index("ix_notification_delivery_due", table_name="notification_deliveries")
    op.drop_table("notification_deliveries")
    op.drop_index(
        "ix_notification_preference_user_workspace",
        table_name="notification_preferences",
    )
    op.drop_table("notification_preferences")
    op.drop_index(
        "ix_notification_channel_workspace_enabled",
        table_name="notification_channels",
    )
    op.drop_table("notification_channels")
    op.drop_constraint(
        "ck_notifications_valid_priority",
        "notifications",
        type_="check",
    )
    op.drop_column("notifications", "priority")
