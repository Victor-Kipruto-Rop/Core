"""Persist upstream identity deletion requests.

Revision ID: ad16e5f6a7b8
Revises: 9c13d4e5f6a7
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "ad16e5f6a7b8"
down_revision: str | None = "9c13d4e5f6a7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "identity_deletion_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_subject", sa.String(length=255), nullable=False),
        sa.Column("identity_issuer", sa.String(length=500), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("attempt_count", sa.Integer(), nullable=False),
        sa.Column("last_error_code", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_identity_deletion_jobs_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_identity_deletion_jobs")),
        sa.UniqueConstraint("user_id", name=op.f("uq_identity_deletion_jobs_user_id")),
    )
    op.create_index(
        "ix_identity_deletion_due", "identity_deletion_jobs", ["status", "available_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_identity_deletion_due", table_name="identity_deletion_jobs")
    op.drop_table("identity_deletion_jobs")
