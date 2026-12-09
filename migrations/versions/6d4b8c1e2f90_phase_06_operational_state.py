"""phase 06 operational state

Revision ID: 6d4b8c1e2f90
Revises: 71aa06b2d8e4
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "6d4b8c1e2f90"
down_revision: str | None = "71aa06b2d8e4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "pipeline_task_logs",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_run_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_task_id", sa.UUID(), nullable=True),
        sa.Column("level", sa.String(length=16), server_default="info", nullable=False),
        sa.Column("message", sa.String(length=4000), nullable=False),
        sa.Column("metadata", sa.JSON(), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pipeline_run_id"], ["pipeline_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["pipeline_task_id"], ["pipeline_tasks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_pipeline_task_log_run_created",
        "pipeline_task_logs",
        ["pipeline_run_id", "created_at"],
    )
    op.create_index(
        "ix_pipeline_task_log_workspace_run",
        "pipeline_task_logs",
        ["workspace_id", "pipeline_run_id"],
    )

    op.create_table(
        "pipeline_run_metrics",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_run_id", sa.UUID(), nullable=False),
        sa.Column("queued_ms", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("execution_ms", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("task_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("succeeded_tasks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("failed_tasks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("skipped_tasks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("retry_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("records_extracted", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("records_processed", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("records_failed", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pipeline_run_id"], ["pipeline_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("pipeline_run_id", name="uq_pipeline_run_metric"),
    )
    op.create_index(
        "ix_pipeline_run_metric_workspace",
        "pipeline_run_metrics",
        ["workspace_id", "pipeline_run_id"],
    )

    op.create_table(
        "pipeline_dead_letters",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_run_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_task_id", sa.UUID(), nullable=True),
        sa.Column("source", sa.String(length=32), server_default="run", nullable=False),
        sa.Column("status", sa.String(length=32), server_default="pending", nullable=False),
        sa.Column("error_code", sa.String(length=64), nullable=False),
        sa.Column("error_summary", sa.String(length=2000), nullable=False),
        sa.Column("retry_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata", sa.JSON(), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pipeline_run_id"], ["pipeline_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["pipeline_task_id"], ["pipeline_tasks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("pipeline_run_id", "source", name="uq_pipeline_dead_letter"),
    )
    op.create_index(
        "ix_pipeline_dead_letter_workspace_status",
        "pipeline_dead_letters",
        ["workspace_id", "status"],
    )

    op.create_table(
        "pipeline_event_subscriptions",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_id", sa.UUID(), nullable=False),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("source_id", sa.UUID(), nullable=True),
        sa.Column("enabled", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("filter", sa.JSON(), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pipeline_id"], ["pipelines.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "pipeline_id",
            "event_type",
            name="uq_pipeline_event_subscription",
        ),
    )
    op.create_index(
        "ix_pipeline_event_subscription_lookup",
        "pipeline_event_subscriptions",
        ["workspace_id", "event_type", "enabled"],
    )

    op.add_column(
        "pipeline_runs",
        sa.Column("timeout_seconds", sa.Integer(), server_default="300", nullable=False),
    )
    op.add_column(
        "pipeline_runs",
        sa.Column("max_attempts", sa.Integer(), server_default="1", nullable=False),
    )
    op.add_column(
        "pipeline_runs",
        sa.Column("backfill_id", sa.UUID(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("pipeline_runs", "backfill_id")
    op.drop_column("pipeline_runs", "max_attempts")
    op.drop_column("pipeline_runs", "timeout_seconds")
    op.drop_index(
        "ix_pipeline_event_subscription_lookup",
        table_name="pipeline_event_subscriptions",
    )
    op.drop_table("pipeline_event_subscriptions")
    op.drop_index(
        "ix_pipeline_dead_letter_workspace_status",
        table_name="pipeline_dead_letters",
    )
    op.drop_table("pipeline_dead_letters")
    op.drop_index(
        "ix_pipeline_run_metric_workspace",
        table_name="pipeline_run_metrics",
    )
    op.drop_table("pipeline_run_metrics")
    op.drop_index(
        "ix_pipeline_task_log_workspace_run",
        table_name="pipeline_task_logs",
    )
    op.drop_index(
        "ix_pipeline_task_log_run_created",
        table_name="pipeline_task_logs",
    )
    op.drop_table("pipeline_task_logs")
