"""Add an indexed PostgreSQL full-text vector for document chunks."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "9b14d2c8a6f1"
down_revision: str | None = "8a13b5c7d9e1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "indexed_chunks",
        sa.Column(
            "search_vector",
            postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('simple', text)", persisted=True),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_indexed_chunks_search_vector",
        "indexed_chunks",
        ["search_vector"],
        postgresql_using="gin",
    )


def downgrade() -> None:
    op.drop_index("ix_indexed_chunks_search_vector", table_name="indexed_chunks")
    op.drop_column("indexed_chunks", "search_vector")
