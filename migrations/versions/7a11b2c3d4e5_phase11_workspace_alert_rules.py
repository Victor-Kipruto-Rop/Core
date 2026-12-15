"""Workspace-safe alert metrics and rule evaluation history.

Revision ID: 7a11b2c3d4e5
Revises: 6f2a4c8d1b3e
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "7a11b2c3d4e5"
down_revision: str | None = "6f2a4c8d1b3e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("ck_notification_alerts_valid_source", "notification_alerts", type_="check")
    op.create_check_constraint(
        "ck_notification_alerts_valid_source",
        "notification_alerts",
        "source IN ('alertmanager', 'prometheus_rule', 'workspace_metric')",
    )
    op.alter_column(
        "notification_alert_rules", "promql", existing_type=sa.String(2000), nullable=True
    )
    op.add_column("notification_alert_rules", sa.Column("metric_key", sa.String(120)))
    op.add_column(
        "notification_escalation_policies",
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
    )
    op.add_column(
        "notification_alert_rules",
        sa.Column("escalation_policy_id", postgresql.UUID(as_uuid=True)),
    )
    op.create_foreign_key(
        "fk_notification_rule_escalation_policy",
        "notification_alert_rules",
        "notification_escalation_policies",
        ["escalation_policy_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_table(
        "notification_alert_rule_evaluations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("rule_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("observed_value", sa.Float()),
        sa.Column("condition_met", sa.Boolean()),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('ok', 'unavailable')",
            name="ck_notification_alert_rule_evaluations_valid_status",
        ),
        sa.ForeignKeyConstraint(["rule_id"], ["notification_alert_rules.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
    )
    op.create_index(
        "ix_notification_rule_evaluation_workspace_rule_time",
        "notification_alert_rule_evaluations",
        ["workspace_id", "rule_id", "evaluated_at"],
    )


def downgrade() -> None:
    existing = (
        op.get_bind()
        .execute(
            sa.text("SELECT count(*) FROM notification_alerts WHERE source = 'workspace_metric'")
        )
        .scalar_one()
    )
    if existing:
        raise RuntimeError("Workspace metric alerts must be exported before downgrade")
    configured_rules = (
        op.get_bind()
        .execute(
            sa.text("SELECT count(*) FROM notification_alert_rules WHERE metric_key IS NOT NULL")
        )
        .scalar_one()
    )
    if configured_rules:
        raise RuntimeError("Workspace metric rules must be exported before downgrade")
    op.drop_constraint("ck_notification_alerts_valid_source", "notification_alerts", type_="check")
    op.create_check_constraint(
        "ck_notification_alerts_valid_source",
        "notification_alerts",
        "source IN ('alertmanager', 'prometheus_rule')",
    )
    op.drop_index(
        "ix_notification_rule_evaluation_workspace_rule_time",
        table_name="notification_alert_rule_evaluations",
    )
    op.drop_table("notification_alert_rule_evaluations")
    op.drop_constraint(
        "fk_notification_rule_escalation_policy",
        "notification_alert_rules",
        type_="foreignkey",
    )
    op.drop_column("notification_alert_rules", "escalation_policy_id")
    op.drop_column("notification_alert_rules", "metric_key")
    op.drop_column("notification_escalation_policies", "timezone")
    op.alter_column(
        "notification_alert_rules", "promql", existing_type=sa.String(2000), nullable=False
    )
