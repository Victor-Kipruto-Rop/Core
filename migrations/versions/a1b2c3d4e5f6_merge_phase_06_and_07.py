"""merge phase 06 operational state and phase 07 processing

Revision ID: a1b2c3d4e5f6
Revises: 6d4b8c1e2f90, 7c8d1e2f3a4b
"""

from collections.abc import Sequence

revision: str = "a1b2c3d4e5f6"
down_revision: tuple[str, str] | None = ("6d4b8c1e2f90", "7c8d1e2f3a4b")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
