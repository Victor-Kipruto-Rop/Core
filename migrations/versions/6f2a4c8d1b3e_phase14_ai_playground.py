"""Persist prompt templates, evaluations, and model comparisons."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "6f2a4c8d1b3e"
down_revision: str | None = "4a71c9d2e6f3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rag_prompt_templates",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("template", sa.Text(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workspace_id", "name", name="uq_rag_prompt_template_workspace_name"),
        sa.UniqueConstraint("id", "workspace_id", name="uq_rag_prompt_template_id_workspace"),
    )
    op.create_index(
        "ix_rag_prompt_template_workspace_updated",
        "rag_prompt_templates",
        ["workspace_id", "updated_at"],
    )
    op.create_table(
        "rag_evaluation_sets",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("cases", sa.JSON(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workspace_id", "name", name="uq_rag_evaluation_set_workspace_name"),
        sa.UniqueConstraint("id", "workspace_id", name="uq_rag_evaluation_set_id_workspace"),
    )
    op.create_index(
        "ix_rag_evaluation_set_workspace_updated",
        "rag_evaluation_sets",
        ["workspace_id", "updated_at"],
    )
    op.create_table(
        "rag_evaluation_runs",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("evaluation_set_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("strategy", sa.String(length=16), nullable=False),
        sa.Column("top_k", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("metrics", sa.JSON(), nullable=False),
        sa.Column("results", sa.JSON(), nullable=False),
        sa.Column("error_type", sa.String(length=100), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["evaluation_set_id", "workspace_id"],
            ["rag_evaluation_sets.id", "rag_evaluation_sets.workspace_id"],
            name="fk_rag_evaluation_run_set_workspace",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_rag_evaluation_run_workspace_created",
        "rag_evaluation_runs",
        ["workspace_id", "created_at"],
    )
    op.create_index(
        "ix_rag_evaluation_run_set_created",
        "rag_evaluation_runs",
        ["evaluation_set_id", "created_at"],
    )
    op.create_table(
        "rag_model_comparisons",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("strategy", sa.String(length=16), nullable=False),
        sa.Column("top_k", sa.Integer(), nullable=False),
        sa.Column("prompt_template_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("knowledge_base_ids", sa.JSON(), nullable=False),
        sa.Column("evidence", sa.JSON(), nullable=False),
        sa.Column("results", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("error_type", sa.String(length=100), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["prompt_template_id"],
            ["rag_prompt_templates.id"],
            name="fk_rag_model_comparison_prompt_template",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_rag_model_comparison_workspace_created",
        "rag_model_comparisons",
        ["workspace_id", "created_at"],
    )
    op.create_index(
        "ix_rag_model_comparison_owner_created",
        "rag_model_comparisons",
        ["workspace_id", "created_by_user_id", "created_at"],
    )
    op.add_column(
        "rag_runs",
        sa.Column("prompt_template_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_rag_run_prompt_template",
        "rag_runs",
        "rag_prompt_templates",
        ["prompt_template_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_rag_run_prompt_template", "rag_runs", type_="foreignkey")
    op.drop_column("rag_runs", "prompt_template_id")
    op.drop_index("ix_rag_model_comparison_owner_created", table_name="rag_model_comparisons")
    op.drop_index(
        "ix_rag_model_comparison_workspace_created",
        table_name="rag_model_comparisons",
    )
    op.drop_table("rag_model_comparisons")
    op.drop_index("ix_rag_evaluation_run_set_created", table_name="rag_evaluation_runs")
    op.drop_index(
        "ix_rag_evaluation_run_workspace_created",
        table_name="rag_evaluation_runs",
    )
    op.drop_table("rag_evaluation_runs")
    op.drop_index(
        "ix_rag_evaluation_set_workspace_updated",
        table_name="rag_evaluation_sets",
    )
    op.drop_table("rag_evaluation_sets")
    op.drop_index(
        "ix_rag_prompt_template_workspace_updated",
        table_name="rag_prompt_templates",
    )
    op.drop_table("rag_prompt_templates")
