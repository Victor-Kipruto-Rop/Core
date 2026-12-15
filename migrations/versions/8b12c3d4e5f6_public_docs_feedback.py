"""Persist anonymous feedback from public documentation pages.

Revision ID: 8b12c3d4e5f6
Revises: 7a11b2c3d4e5
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "8b12c3d4e5f6"
down_revision: str | None = "7a11b2c3d4e5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "documentation_feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("page_slug", sa.String(length=160), nullable=False),
        sa.Column("page_version", sa.String(length=32), nullable=False),
        sa.Column("helpful", sa.Boolean(), nullable=False),
        sa.Column("reasons", sa.JSON(), nullable=False),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_documentation_feedback")),
    )
    op.create_index(
        "ix_documentation_feedback_page_created",
        "documentation_feedback",
        ["page_slug", "created_at"],
    )
    op.create_index(
        "ix_documentation_feedback_created",
        "documentation_feedback",
        ["created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_documentation_feedback_created",
        table_name="documentation_feedback",
    )
    op.drop_index(
        "ix_documentation_feedback_page_created",
        table_name="documentation_feedback",
    )
    op.drop_table("documentation_feedback")
