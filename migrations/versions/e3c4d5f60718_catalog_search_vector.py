"""Use a stored search vector for reliable catalog indexing.

Revision ID: e3c4d5f60718
Revises: d3f0e2b4a1c9
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e3c4d5f60718"
down_revision: str | None = "d3f0e2b4a1c9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SEARCH_VECTOR_EXPRESSION = (
    "to_tsvector('simple', coalesce(name, '') || ' ' || "
    "coalesce(description, '') || ' ' || coalesce(business_domain, '') || ' ' || "
    "coalesce(catalog_tags::text, '') || ' ' || "
    "coalesce(schema_definition::text, ''))"
)


def upgrade() -> None:
    op.drop_index("ix_datasets_catalog_search", table_name="datasets")
    op.add_column(
        "datasets",
        sa.Column(
            "catalog_search_vector",
            postgresql.TSVECTOR(),
            sa.Computed(_SEARCH_VECTOR_EXPRESSION, persisted=True),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_datasets_catalog_search",
        "datasets",
        ["catalog_search_vector"],
        postgresql_using="gin",
    )


def downgrade() -> None:
    op.drop_index("ix_datasets_catalog_search", table_name="datasets")
    op.drop_column("datasets", "catalog_search_vector")
    op.create_index(
        "ix_datasets_catalog_search",
        "datasets",
        [
            sa.text(
                "to_tsvector('simple', coalesce(name, '') || ' ' || "
                "coalesce(description, '') || ' ' || coalesce(business_domain, '') || ' ' || "
                "coalesce(catalog_tags::text, '') || ' ' || "
                "coalesce(schema_definition::text, ''))"
            )
        ],
        postgresql_using="gin",
    )
