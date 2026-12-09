"""phase 08 storage metadata

Revision ID: b8e3f1a2c4d5
Revises: a1b2c3d4e5f6
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b8e3f1a2c4d5"
down_revision: str | None = "a1b2c3d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "storage_connections",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("endpoint", sa.String(length=2048), nullable=True),
        sa.Column("region", sa.String(length=64), nullable=True),
        sa.Column("bucket", sa.String(length=255), nullable=False),
        sa.Column("base_prefix", sa.String(length=1024), server_default="", nullable=False),
        sa.Column("credential_id", sa.UUID(), nullable=True),
        sa.Column("status", sa.String(length=32), server_default="configured", nullable=False),
        sa.Column("health_status", sa.String(length=32), server_default="unknown", nullable=False),
        sa.Column("last_tested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("read_enabled", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("write_enabled", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("is_default", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("configuration_version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["credential_id"], ["credentials.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_connections")),
        sa.UniqueConstraint("workspace_id", "name", name="uq_storage_connection_workspace_name"),
    )
    op.create_index(
        "ix_storage_connection_workspace_status",
        "storage_connections",
        ["workspace_id", "status"],
    )

    op.create_table(
        "storage_objects",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("connection_id", sa.UUID(), nullable=False),
        sa.Column("object_key", sa.String(length=1024), nullable=False),
        sa.Column("storage_layer", sa.String(length=32), nullable=False),
        sa.Column("content_type", sa.String(length=255), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("checksum_sha256", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="pending", nullable=False),
        sa.Column("dataset_id", sa.UUID(), nullable=True),
        sa.Column("dataset_version_id", sa.UUID(), nullable=True),
        sa.Column("metadata", sa.JSON(), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["connection_id"], ["storage_connections.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["dataset_id"], ["datasets.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["dataset_version_id"], ["dataset_versions.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_objects")),
        sa.UniqueConstraint("connection_id", "object_key", name="uq_storage_object_connection_key"),
    )
    op.create_index(
        "ix_storage_object_workspace_connection",
        "storage_objects",
        ["workspace_id", "connection_id"],
    )

    op.create_table(
        "storage_upload_sessions",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("connection_id", sa.UUID(), nullable=False),
        sa.Column("object_key", sa.String(length=1024), nullable=False),
        sa.Column("upload_id", sa.String(length=512), nullable=True),
        sa.Column("content_type", sa.String(length=255), nullable=False),
        sa.Column("expected_size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("uploaded_size_bytes", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("checksum_sha256", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=32), server_default="pending", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("aborted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["connection_id"], ["storage_connections.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_upload_sessions")),
    )
    op.create_index(
        "ix_storage_upload_workspace_status",
        "storage_upload_sessions",
        ["workspace_id", "status"],
    )

    op.create_table(
        "storage_upload_parts",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("upload_session_id", sa.UUID(), nullable=False),
        sa.Column("part_number", sa.Integer(), nullable=False),
        sa.Column("checksum_sha256", sa.String(length=64), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("etag", sa.String(length=255), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["upload_session_id"], ["storage_upload_sessions.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_upload_parts")),
        sa.UniqueConstraint(
            "upload_session_id", "part_number", name="uq_storage_upload_part_number"
        ),
    )
    op.create_index(
        "ix_storage_upload_part_session",
        "storage_upload_parts",
        ["upload_session_id", "part_number"],
    )

    op.create_table(
        "storage_quota_reservations",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("operation_idempotency_key", sa.String(length=255), nullable=False),
        sa.Column("reserved_bytes", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="reserved", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_quota_reservations")),
        sa.UniqueConstraint(
            "workspace_id",
            "operation_idempotency_key",
            name="uq_storage_quota_operation",
        ),
    )
    op.create_table(
        "storage_retention_policies",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("storage_layer", sa.String(length=32), nullable=False),
        sa.Column("retention_days", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="draft", nullable=False),
        sa.Column("previewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_retention_policies")),
    )
    op.create_table(
        "storage_reconciliation_runs",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="pending", nullable=False),
        sa.Column("dry_run", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("discrepancy_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("details", sa.JSON(), server_default=sa.text("'[]'"), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_reconciliation_runs")),
    )
    op.create_table(
        "storage_exports",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("dataset_id", sa.UUID(), nullable=False),
        sa.Column("dataset_version_id", sa.UUID(), nullable=True),
        sa.Column("connection_id", sa.UUID(), nullable=True),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("format", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="pending", nullable=False),
        sa.Column("object_key", sa.String(length=1024), nullable=True),
        sa.Column("checksum_sha256", sa.String(length=64), nullable=True),
        sa.Column("byte_size", sa.BigInteger(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["connection_id"], ["storage_connections.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["dataset_id"], ["datasets.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["dataset_version_id"], ["dataset_versions.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_exports")),
    )
    op.create_index(
        "ix_storage_export_workspace_status",
        "storage_exports",
        ["workspace_id", "status"],
    )

    op.add_column(
        "dataset_versions",
        sa.Column("storage_connection_id", sa.UUID(), nullable=True),
    )
    op.add_column(
        "dataset_versions", sa.Column("storage_layer", sa.String(length=32), nullable=True)
    )
    op.add_column(
        "dataset_versions",
        sa.Column(
            "publication_status", sa.String(length=32), server_default="committed", nullable=False
        ),
    )
    op.add_column(
        "dataset_versions", sa.Column("manifest_reference", sa.String(length=1024), nullable=True)
    )
    op.add_column(
        "dataset_versions",
        sa.Column("object_count", sa.BigInteger(), server_default="0", nullable=False),
    )
    op.add_column(
        "dataset_versions", sa.Column("physical_size_bytes", sa.BigInteger(), nullable=True)
    )
    op.add_column("dataset_versions", sa.Column("parent_version_id", sa.UUID(), nullable=True))
    op.add_column(
        "dataset_versions",
        sa.Column(
            "integrity_status", sa.String(length=32), server_default="unknown", nullable=False
        ),
    )
    op.create_foreign_key(
        "fk_dataset_versions_storage_connection_id",
        "dataset_versions",
        "storage_connections",
        ["storage_connection_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_dataset_versions_parent_version_id",
        "dataset_versions",
        "dataset_versions",
        ["parent_version_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_dataset_versions_parent_version_id",
        "dataset_versions",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_dataset_versions_storage_connection_id",
        "dataset_versions",
        type_="foreignkey",
    )
    op.drop_column("dataset_versions", "integrity_status")
    op.drop_column("dataset_versions", "parent_version_id")
    op.drop_column("dataset_versions", "physical_size_bytes")
    op.drop_column("dataset_versions", "object_count")
    op.drop_column("dataset_versions", "manifest_reference")
    op.drop_column("dataset_versions", "publication_status")
    op.drop_column("dataset_versions", "storage_layer")
    op.drop_column("dataset_versions", "storage_connection_id")
    op.drop_index("ix_storage_export_workspace_status", table_name="storage_exports")
    op.drop_table("storage_exports")
    op.drop_table("storage_reconciliation_runs")
    op.drop_table("storage_retention_policies")
    op.drop_table("storage_quota_reservations")
    op.drop_index("ix_storage_upload_part_session", table_name="storage_upload_parts")
    op.drop_table("storage_upload_parts")
    op.drop_index("ix_storage_upload_workspace_status", table_name="storage_upload_sessions")
    op.drop_table("storage_upload_sessions")
    op.drop_index("ix_storage_object_workspace_connection", table_name="storage_objects")
    op.drop_table("storage_objects")
    op.drop_index("ix_storage_connection_workspace_status", table_name="storage_connections")
    op.drop_table("storage_connections")
