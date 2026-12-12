"""Persist workspace-owned RAG conversations and retrieval runs."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c72a1e9b4d30"
down_revision: str | None = "9b14d2c8a6f1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rag_conversations",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("id", "workspace_id", name="uq_rag_conversation_id_workspace"),
    )
    op.create_index(
        "ix_rag_conversation_workspace_owner_updated",
        "rag_conversations",
        ["workspace_id", "owner_user_id", "updated_at"],
    )
    op.create_table(
        "rag_runs",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("conversation_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text()),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("strategy", sa.String(length=16), nullable=False),
        sa.Column("top_k", sa.Integer(), nullable=False),
        sa.Column("knowledge_base_ids", sa.JSON(), nullable=False),
        sa.Column("evidence", sa.JSON(), nullable=False),
        sa.Column("citations", sa.JSON(), nullable=False),
        sa.Column("provider", sa.String(length=24)),
        sa.Column("model", sa.String(length=255)),
        sa.Column("input_tokens", sa.Integer()),
        sa.Column("output_tokens", sa.Integer()),
        sa.Column("latency_ms", sa.Integer()),
        sa.Column("error_type", sa.String(length=100)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["conversation_id", "workspace_id"],
            ["rag_conversations.id", "rag_conversations.workspace_id"],
            name="fk_rag_run_conversation_workspace",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rag_run_workspace_created", "rag_runs", ["workspace_id", "created_at"])
    op.create_index(
        "ix_rag_run_conversation_created", "rag_runs", ["conversation_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_rag_run_conversation_created", table_name="rag_runs")
    op.drop_index("ix_rag_run_workspace_created", table_name="rag_runs")
    op.drop_table("rag_runs")
    op.drop_index(
        "ix_rag_conversation_workspace_owner_updated",
        table_name="rag_conversations",
    )
    op.drop_table("rag_conversations")
