"""phase 07 processing and quality

Revision ID: 7c8d1e2f3a4b
Revises: 71aa06b2d8e4
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7c8d1e2f3a4b"
down_revision: str | None = "71aa06b2d8e4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "processing_runs",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("pipeline_run_id", sa.UUID(), nullable=True),
        sa.Column("dataset_id", sa.UUID(), nullable=True),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("transform_contract", sa.JSON(), nullable=False),
        sa.Column("quality_rules", sa.JSON(), nullable=False),
        sa.Column("input_record_count", sa.BigInteger(), nullable=False),
        sa.Column("valid_record_count", sa.BigInteger(), nullable=False),
        sa.Column("quarantine_record_count", sa.BigInteger(), nullable=False),
        sa.Column("output_uri", sa.String(length=1000), nullable=True),
        sa.Column("quarantine_uri", sa.String(length=1000), nullable=True),
        sa.Column("output_checksum", sa.String(length=64), nullable=True),
        sa.Column("quality_errors", sa.JSON(), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_summary", sa.String(length=2000), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["dataset_id"], ["datasets.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["pipeline_run_id"], ["pipeline_runs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_processing_runs")),
    )
    op.create_index(
        "ix_processing_run_workspace_created",
        "processing_runs",
        ["workspace_id", "created_at"],
    )
    op.create_index(
        "ix_processing_run_workspace_status",
        "processing_runs",
        ["workspace_id", "status"],
    )
    op.create_table(
        "quarantine_records",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("processing_run_id", sa.UUID(), nullable=False),
        sa.Column("source_record_index", sa.Integer(), nullable=False),
        sa.Column("failed_rules", sa.JSON(), nullable=False),
        sa.Column("record_payload", sa.JSON(), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["processing_run_id"], ["processing_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_quarantine_records")),
    )
    op.create_index(
        "ix_quarantine_workspace_run",
        "quarantine_records",
        ["workspace_id", "processing_run_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_quarantine_workspace_run", table_name="quarantine_records")
    op.drop_table("quarantine_records")
    op.drop_index("ix_processing_run_workspace_status", table_name="processing_runs")
    op.drop_index("ix_processing_run_workspace_created", table_name="processing_runs")
    op.drop_table("processing_runs")
