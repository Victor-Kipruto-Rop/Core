"""phase 05 connector ingestion models

Revision ID: 4f7c2d8a19b3
Revises: 6631fa01f80a
Create Date: 2026-12-08 02:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "4f7c2d8a19b3"
down_revision: str | None = "6631fa01f80a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "source_streams",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("selected", sa.Boolean(), nullable=False),
        sa.Column("cursor_field", sa.String(length=255), nullable=True),
        sa.Column("primary_key_fields", sa.JSON(), nullable=False),
        sa.Column("latest_schema_version", sa.Integer(), nullable=False),
        sa.Column("metadata", sa.JSON(), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_source_streams")),
        sa.UniqueConstraint("workspace_id", "data_source_id", "name", name="uq_source_stream_name"),
    )
    op.create_index(
        "ix_source_stream_workspace_source",
        "source_streams",
        ["workspace_id", "data_source_id"],
    )

    op.create_table(
        "ingestion_runs",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("trigger_type", sa.String(length=32), nullable=False),
        sa.Column("mode", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("records_extracted", sa.BigInteger(), nullable=False),
        sa.Column("batches_written", sa.Integer(), nullable=False),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_summary", sa.String(length=2000), nullable=True),
        sa.Column("error_retryable", sa.Boolean(), nullable=False),
        sa.Column("cancel_requested", sa.Boolean(), nullable=False),
        sa.Column("checkpoint_snapshot", sa.JSON(), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ingestion_runs")),
    )
    op.create_index(
        "ix_ingestion_run_workspace_source_created",
        "ingestion_runs",
        ["workspace_id", "data_source_id", "created_at"],
    )
    op.create_index(
        "ix_ingestion_run_workspace_status", "ingestion_runs", ["workspace_id", "status"]
    )
    op.create_index(
        "uq_ingestion_run_active_manual_source",
        "ingestion_runs",
        ["workspace_id", "data_source_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('queued', 'running') AND trigger_type <> 'webhook'"),
    )

    op.create_table(
        "schema_versions",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("source_stream_id", sa.UUID(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("schema_definition", sa.JSON(), nullable=False),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_stream_id"], ["source_streams.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_schema_versions")),
        sa.UniqueConstraint("source_stream_id", "version", name="uq_schema_version_stream"),
    )
    op.create_index(
        "ix_schema_version_workspace_stream",
        "schema_versions",
        ["workspace_id", "source_stream_id"],
    )

    op.create_table(
        "raw_object_manifests",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("ingestion_run_id", sa.UUID(), nullable=False),
        sa.Column("object_key", sa.String(length=1024), nullable=False),
        sa.Column("storage_backend", sa.String(length=32), nullable=False),
        sa.Column("content_type", sa.String(length=255), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("checksum_sha256", sa.String(length=64), nullable=False),
        sa.Column("record_count", sa.Integer(), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["ingestion_run_id"], ["ingestion_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_raw_object_manifests")),
        sa.UniqueConstraint(
            "workspace_id", "data_source_id", "object_key", name="uq_raw_manifest_object"
        ),
    )
    op.create_index(
        "ix_raw_manifest_workspace_source_created",
        "raw_object_manifests",
        ["workspace_id", "data_source_id", "created_at"],
    )

    op.create_table(
        "ingestion_batches",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("ingestion_run_id", sa.UUID(), nullable=False),
        sa.Column("stream_name", sa.String(length=255), nullable=False),
        sa.Column("idempotency_key", sa.String(length=64), nullable=False),
        sa.Column("record_count", sa.Integer(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("raw_manifest_id", sa.UUID(), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["ingestion_run_id"], ["ingestion_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["raw_manifest_id"], ["raw_object_manifests.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ingestion_batches")),
        sa.UniqueConstraint(
            "workspace_id",
            "data_source_id",
            "idempotency_key",
            name="uq_ingestion_batch_idempotency",
        ),
    )
    op.create_index(
        "ix_ingestion_batch_workspace_run",
        "ingestion_batches",
        ["workspace_id", "ingestion_run_id"],
    )

    op.create_table(
        "schema_change_events",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("source_stream_id", sa.UUID(), nullable=False),
        sa.Column("previous_version", sa.Integer(), nullable=True),
        sa.Column("current_version", sa.Integer(), nullable=False),
        sa.Column("change_type", sa.String(length=32), nullable=False),
        sa.Column("changes", sa.JSON(), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_stream_id"], ["source_streams.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_schema_change_events")),
    )
    op.create_index(
        "ix_schema_change_workspace_source_created",
        "schema_change_events",
        ["workspace_id", "data_source_id", "created_at"],
    )

    op.create_table(
        "webhook_receipts",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("data_source_id", sa.UUID(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=255), nullable=False),
        sa.Column("payload_digest", sa.String(length=64), nullable=False),
        sa.Column("record_count", sa.Integer(), nullable=False),
        sa.Column("ingestion_run_id", sa.UUID(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["data_source_id"], ["data_sources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["ingestion_run_id"], ["ingestion_runs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_webhook_receipts")),
        sa.UniqueConstraint(
            "workspace_id",
            "data_source_id",
            "idempotency_key",
            name="uq_webhook_receipt_idempotency",
        ),
    )
    op.create_index(
        "ix_webhook_receipt_workspace_source",
        "webhook_receipts",
        ["workspace_id", "data_source_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_webhook_receipt_workspace_source", table_name="webhook_receipts")
    op.drop_table("webhook_receipts")
    op.drop_index("ix_schema_change_workspace_source_created", table_name="schema_change_events")
    op.drop_table("schema_change_events")
    op.drop_index("ix_ingestion_batch_workspace_run", table_name="ingestion_batches")
    op.drop_table("ingestion_batches")
    op.drop_index("ix_raw_manifest_workspace_source_created", table_name="raw_object_manifests")
    op.drop_table("raw_object_manifests")
    op.drop_index("ix_schema_version_workspace_stream", table_name="schema_versions")
    op.drop_table("schema_versions")
    op.drop_index("ix_ingestion_run_workspace_status", table_name="ingestion_runs")
    op.drop_index("uq_ingestion_run_active_manual_source", table_name="ingestion_runs")
    op.drop_index("ix_ingestion_run_workspace_source_created", table_name="ingestion_runs")
    op.drop_table("ingestion_runs")
    op.drop_index("ix_source_stream_workspace_source", table_name="source_streams")
    op.drop_table("source_streams")
