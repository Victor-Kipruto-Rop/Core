"""Add searchable catalog metadata to datasets.

Revision ID: d3f0e2b4a1c9
Revises: c1d2e3f4a5b6
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d3f0e2b4a1c9"
down_revision: str | None = "c1d2e3f4a5b6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("datasets", sa.Column("business_domain", sa.String(length=255), nullable=True))
    op.add_column(
        "datasets",
        sa.Column(
            "catalog_tags",
            sa.JSON(),
            server_default=sa.text("'[]'::json"),
            nullable=False,
        ),
    )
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
    op.alter_column("datasets", "catalog_tags", server_default=None)


def downgrade() -> None:
    op.drop_index("ix_datasets_catalog_search", table_name="datasets")
    op.drop_column("datasets", "catalog_tags")
    op.drop_column("datasets", "business_domain")
