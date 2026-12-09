"""Add per-document owner and explicit user grants.

Revision ID: 8a13b5c7d9e1
Revises: 7f12a3b4c5d6
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "8a13b5c7d9e1"
down_revision: str | None = "7f12a3b4c5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "knowledge_bases",
        sa.Column(
            "external_embedding_authorized",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.alter_column("knowledge_bases", "external_embedding_authorized", server_default=None)
    op.add_column(
        "knowledge_bases",
        sa.Column(
            "cost_per_million_tokens_micros",
            sa.Integer(),
            nullable=False,
            server_default="20000",
        ),
    )
    op.execute(
        "UPDATE knowledge_bases SET cost_per_million_tokens_micros = 0 WHERE provider = 'ollama'"
    )
    op.alter_column("knowledge_bases", "cost_per_million_tokens_micros", server_default=None)
    op.add_column(
        "knowledge_bases",
        sa.Column("chunking_strategy", sa.String(24), nullable=False, server_default="fixed"),
    )
    op.alter_column("knowledge_bases", "chunking_strategy", server_default=None)
    op.add_column(
        "knowledge_bases",
        sa.Column(
            "semantic_similarity_threshold",
            sa.Float(),
            nullable=False,
            server_default="0.72",
        ),
    )
    op.alter_column("knowledge_bases", "semantic_similarity_threshold", server_default=None)
    op.add_column(
        "indexed_documents",
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_indexed_documents_owner_user_id_users",
        "indexed_documents",
        "users",
        ["owner_user_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_indexed_document_owner_user", "indexed_documents", ["owner_user_id"])
    op.create_table(
        "indexed_document_grants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "document_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("indexed_documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("document_id", "user_id", name="uq_indexed_document_grant_user"),
    )
    op.create_index(
        "ix_indexed_document_grant_workspace_user",
        "indexed_document_grants",
        ["workspace_id", "user_id"],
    )
    op.create_table(
        "index_snapshots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "knowledge_base_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("knowledge_bases.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("snapshot_name", sa.String(255), nullable=False),
        sa.Column("point_count", sa.BigInteger(), nullable=False),
        sa.Column("size_bytes", sa.BigInteger()),
        sa.Column("checksum", sa.String(128)),
        sa.Column(
            "created_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("knowledge_base_id", "snapshot_name", name="uq_index_snapshot_name"),
    )
    op.create_index(
        "ix_index_snapshot_workspace_kb",
        "index_snapshots",
        ["workspace_id", "knowledge_base_id"],
    )
    op.create_table(
        "embedding_usage",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "knowledge_base_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("knowledge_bases.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "job_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("indexing_jobs.id", ondelete="SET NULL"),
        ),
        sa.Column("provider", sa.String(24), nullable=False),
        sa.Column("model", sa.String(255), nullable=False),
        sa.Column("input_tokens", sa.BigInteger(), nullable=False),
        sa.Column("cost_micros", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("error_type", sa.String(100)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
    )
    op.create_index(
        "ix_embedding_usage_workspace_created", "embedding_usage", ["workspace_id", "created_at"]
    )
    op.create_index(
        "ix_embedding_usage_kb_created", "embedding_usage", ["knowledge_base_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_embedding_usage_kb_created", table_name="embedding_usage")
    op.drop_index("ix_embedding_usage_workspace_created", table_name="embedding_usage")
    op.drop_table("embedding_usage")
    op.drop_index("ix_index_snapshot_workspace_kb", table_name="index_snapshots")
    op.drop_table("index_snapshots")
    op.drop_index("ix_indexed_document_grant_workspace_user", table_name="indexed_document_grants")
    op.drop_table("indexed_document_grants")
    op.drop_index("ix_indexed_document_owner_user", table_name="indexed_documents")
    op.drop_constraint(
        "fk_indexed_documents_owner_user_id_users", "indexed_documents", type_="foreignkey"
    )
    op.drop_column("indexed_documents", "owner_user_id")
    op.drop_column("knowledge_bases", "semantic_similarity_threshold")
    op.drop_column("knowledge_bases", "chunking_strategy")
    op.drop_column("knowledge_bases", "external_embedding_authorized")
    op.drop_column("knowledge_bases", "cost_per_million_tokens_micros")
