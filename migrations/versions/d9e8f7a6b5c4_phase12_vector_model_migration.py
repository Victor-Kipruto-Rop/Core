"""Track shadow-index embedding model migrations."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d9e8f7a6b5c4"
down_revision: str | None = "c72a1e9b4d30"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "vector_model_migrations",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("knowledge_base_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("requested_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("source_collection", sa.String(length=128), nullable=False),
        sa.Column("target_collection", sa.String(length=128), nullable=False),
        sa.Column("target_provider", sa.String(length=24), nullable=False),
        sa.Column("target_model", sa.String(length=255), nullable=False),
        sa.Column("target_dimension", sa.Integer(), nullable=False),
        sa.Column(
            "target_external_embedding_authorized",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column(
            "target_cost_per_million_tokens_micros",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("total_points", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("processed_points", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("error_type", sa.String(length=100), nullable=True),
        sa.Column(
            "cleanup_status", sa.String(length=16), nullable=False, server_default="not_needed"
        ),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["knowledge_base_id"], ["knowledge_bases.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["requested_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("target_collection", name="uq_vector_model_migration_collection"),
    )
    op.create_index(
        "uq_vector_model_migration_active",
        "vector_model_migrations",
        ["knowledge_base_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('pending', 'building')"),
    )
    op.create_index(
        "ix_vector_model_migration_workspace_created",
        "vector_model_migrations",
        ["workspace_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_vector_model_migration_workspace_created",
        table_name="vector_model_migrations",
    )
    op.drop_index(
        "uq_vector_model_migration_active",
        table_name="vector_model_migrations",
    )
    op.drop_table("vector_model_migrations")
