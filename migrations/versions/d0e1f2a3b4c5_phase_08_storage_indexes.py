"""Add Phase 08 metadata status indexes declared by the ORM models.

Revision ID: d0e1f2a3b4c5
Revises: c9d8e7f6a5b4
"""

from collections.abc import Sequence

from alembic import op

revision: str = "d0e1f2a3b4c5"
down_revision: str | None = "c9d8e7f6a5b4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_storage_quota_reservation_workspace_status",
        "storage_quota_reservations",
        ["workspace_id", "status"],
    )
    op.create_index(
        "ix_storage_reconciliation_workspace_status",
        "storage_reconciliation_runs",
        ["workspace_id", "status"],
    )
    op.create_index(
        "ix_storage_retention_workspace_status",
        "storage_retention_policies",
        ["workspace_id", "status"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_storage_retention_workspace_status", table_name="storage_retention_policies"
    )
    op.drop_index(
        "ix_storage_reconciliation_workspace_status", table_name="storage_reconciliation_runs"
    )
    op.drop_index(
        "ix_storage_quota_reservation_workspace_status", table_name="storage_quota_reservations"
    )
