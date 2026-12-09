"""Track workspace onboarding for each membership.

Revision ID: c1d2e3f4a5b6
Revises: f2a3b4c5d6e7
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c1d2e3f4a5b6"
down_revision: str | None = "f2a3b4c5d6e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "workspace_memberships",
        sa.Column("onboarding_completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        sa.text("UPDATE workspace_memberships SET onboarding_completed_at = CURRENT_TIMESTAMP")
    )


def downgrade() -> None:
    op.drop_column("workspace_memberships", "onboarding_completed_at")
