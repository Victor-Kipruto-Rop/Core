"""phase 06 orchestration idempotency constraints

Revision ID: 71aa06b2d8e4
Revises: 4f7c2d8a19b3
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "71aa06b2d8e4"
down_revision: str | None = "4f7c2d8a19b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "pipeline_schedules",
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column("end_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column(
            "misfire_policy",
            sa.String(length=32),
            server_default="skip",
            nullable=False,
        ),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column(
            "overlap_policy",
            sa.String(length=32),
            server_default="skip",
            nullable=False,
        ),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column("max_catch_up", sa.Integer(), server_default="5", nullable=False),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column(
            "skipped_occurrences", sa.Integer(), server_default="0", nullable=False
        ),
    )
    op.add_column(
        "pipeline_schedules",
        sa.Column(
            "execution_parameters",
            sa.JSON(),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )
    op.add_column(
        "pipelines",
        sa.Column("published_version_id", sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        "fk_pipelines_published_version_id_pipeline_versions",
        "pipelines",
        "pipeline_versions",
        ["published_version_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "pipeline_runs",
        sa.Column("trigger_identifier", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "pipeline_runs",
        sa.Column("initiated_by", sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        "fk_pipeline_runs_initiated_by_users",
        "pipeline_runs",
        "users",
        ["initiated_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "pipeline_runs",
        sa.Column("correlation_id", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "pipeline_runs",
        sa.Column(
            "execution_parameters",
            sa.JSON(),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )
    op.execute(
        """
        UPDATE pipelines
        SET published_version_id = current_version_id
        WHERE status = 'published'
          AND current_version_id IN (
              SELECT id FROM pipeline_versions WHERE published_at IS NOT NULL
          )
        """
    )
    op.create_unique_constraint(
        "uq_pipeline_run_workspace_idempotency",
        "pipeline_runs",
        ["workspace_id", "idempotency_key"],
    )
    op.create_unique_constraint(
        "uq_pipeline_task_run_node",
        "pipeline_tasks",
        ["pipeline_run_id", "node_id"],
    )
    op.create_table(
        "pipeline_task_attempts",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_task_id", sa.UUID(), nullable=False),
        sa.Column("attempt_number", sa.Integer(), nullable=False),
        sa.Column("worker_id", sa.String(length=255), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("heartbeat_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.BigInteger(), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_summary", sa.String(length=2000), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pipeline_task_id"], ["pipeline_tasks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pipeline_task_attempts")),
        sa.UniqueConstraint("pipeline_task_id", "attempt_number", name="uq_pipeline_task_attempt"),
    )
    op.create_index(
        "ix_pipeline_task_attempt_workspace_task",
        "pipeline_task_attempts",
        ["workspace_id", "pipeline_task_id"],
    )
    op.create_table(
        "pipeline_schedule_occurrences",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("schedule_id", sa.UUID(), nullable=False),
        sa.Column("scheduled_for", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("pipeline_run_id", sa.UUID(), nullable=True),
        sa.Column("detail", sa.String(length=1000), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pipeline_run_id"], ["pipeline_runs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["schedule_id"], ["pipeline_schedules.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pipeline_schedule_occurrences")),
        sa.UniqueConstraint(
            "schedule_id", "scheduled_for", name="uq_pipeline_schedule_occurrence"
        ),
    )
    op.create_index(
        "ix_pipeline_schedule_occurrence_pending",
        "pipeline_schedule_occurrences",
        ["workspace_id", "status", "scheduled_for"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_pipeline_schedule_occurrence_pending",
        table_name="pipeline_schedule_occurrences",
    )
    op.drop_table("pipeline_schedule_occurrences")
    op.drop_index("ix_pipeline_task_attempt_workspace_task", table_name="pipeline_task_attempts")
    op.drop_table("pipeline_task_attempts")
    op.drop_constraint("uq_pipeline_task_run_node", "pipeline_tasks", type_="unique")
    op.drop_constraint("uq_pipeline_run_workspace_idempotency", "pipeline_runs", type_="unique")
    op.drop_constraint(
        "fk_pipelines_published_version_id_pipeline_versions",
        "pipelines",
        type_="foreignkey",
    )
    op.drop_column("pipelines", "published_version_id")
    op.drop_column("pipeline_runs", "execution_parameters")
    op.drop_column("pipeline_runs", "correlation_id")
    op.drop_constraint("fk_pipeline_runs_initiated_by_users", "pipeline_runs", type_="foreignkey")
    op.drop_column("pipeline_runs", "initiated_by")
    op.drop_column("pipeline_runs", "trigger_identifier")
    op.drop_column("pipeline_schedules", "execution_parameters")
    op.drop_column("pipeline_schedules", "skipped_occurrences")
    op.drop_column("pipeline_schedules", "max_catch_up")
    op.drop_column("pipeline_schedules", "overlap_policy")
    op.drop_column("pipeline_schedules", "misfire_policy")
    op.drop_column("pipeline_schedules", "last_run_at")
    op.drop_column("pipeline_schedules", "end_at")
    op.drop_column("pipeline_schedules", "start_at")
