"""Add immutable dataset publication status constraints.

Revision ID: e1f2a3b4c5d6
Revises: d0e1f2a3b4c5
"""

from collections.abc import Sequence

from alembic import op

revision: str = "e1f2a3b4c5d6"
down_revision: str | None = "d0e1f2a3b4c5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_check_constraint(
        "ck_dataset_version_publication_status",
        "dataset_versions",
        "publication_status IN "
        "('PENDING','WRITING','VERIFYING','COMMITTING','COMMITTED','FAILED','CANCELLED','DELETING','DELETED','committed')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_dataset_version_publication_status",
        "dataset_versions",
        type_="check",
    )
