"""Persist safe, version-specific dataset profile summaries.

Revision ID: f5e6d7c8b9a0
Revises: e3c4d5f60718
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f5e6d7c8b9a0"
down_revision: str | None = "e3c4d5f60718"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "dataset_versions",
        sa.Column(
            "profile_summary",
            sa.JSON(),
            server_default=sa.text("'{}'::json"),
            nullable=False,
        ),
    )
    op.alter_column("dataset_versions", "profile_summary", server_default=None)


def downgrade() -> None:
    op.drop_column("dataset_versions", "profile_summary")
