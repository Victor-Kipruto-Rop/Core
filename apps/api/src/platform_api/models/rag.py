"""Workspace-scoped persisted RAG conversations and retrieval runs."""

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class RAGConversation(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "rag_conversations"
    __table_args__ = (
        UniqueConstraint("id", "workspace_id", name="uq_rag_conversation_id_workspace"),
        Index(
            "ix_rag_conversation_workspace_owner_updated",
            "workspace_id",
            "owner_user_id",
            "updated_at",
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    owner_user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), default="New conversation", nullable=False)


class RAGRun(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "rag_runs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["conversation_id", "workspace_id"],
            ["rag_conversations.id", "rag_conversations.workspace_id"],
            name="fk_rag_run_conversation_workspace",
            ondelete="CASCADE",
        ),
        Index("ix_rag_run_workspace_created", "workspace_id", "created_at"),
        Index("ix_rag_run_conversation_created", "conversation_id", "created_at"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    conversation_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    query: Mapped[str] = mapped_column(Text, nullable=False)
    answer: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24), default="retrieving", nullable=False)
    strategy: Mapped[str] = mapped_column(String(16), nullable=False)
    top_k: Mapped[int] = mapped_column(Integer, nullable=False)
    knowledge_base_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    evidence: Mapped[list[dict[str, object]]] = mapped_column(JSON, default=list, nullable=False)
    citations: Mapped[list[dict[str, object]]] = mapped_column(JSON, default=list, nullable=False)
    provider: Mapped[str | None] = mapped_column(String(24))
    model: Mapped[str | None] = mapped_column(String(255))
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error_type: Mapped[str | None] = mapped_column(String(100))
    prompt_template_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "rag_prompt_templates.id",
            name="fk_rag_run_prompt_template",
            ondelete="SET NULL",
        ),
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RAGPromptTemplate(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "rag_prompt_templates"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_rag_prompt_template_workspace_name"),
        UniqueConstraint("id", "workspace_id", name="uq_rag_prompt_template_id_workspace"),
        Index("ix_rag_prompt_template_workspace_updated", "workspace_id", "updated_at"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500))
    template: Mapped[str] = mapped_column(Text, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class RAGEvaluationSet(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "rag_evaluation_sets"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_rag_evaluation_set_workspace_name"),
        UniqueConstraint("id", "workspace_id", name="uq_rag_evaluation_set_id_workspace"),
        Index("ix_rag_evaluation_set_workspace_updated", "workspace_id", "updated_at"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500))
    cases: Mapped[list[dict[str, object]]] = mapped_column(JSON, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class RAGEvaluationRun(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "rag_evaluation_runs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["evaluation_set_id", "workspace_id"],
            ["rag_evaluation_sets.id", "rag_evaluation_sets.workspace_id"],
            name="fk_rag_evaluation_run_set_workspace",
            ondelete="CASCADE",
        ),
        Index("ix_rag_evaluation_run_workspace_created", "workspace_id", "created_at"),
        Index(
            "ix_rag_evaluation_run_set_created",
            "evaluation_set_id",
            "created_at",
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    evaluation_set_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    strategy: Mapped[str] = mapped_column(String(16), nullable=False)
    top_k: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="running", nullable=False)
    metrics: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    results: Mapped[list[dict[str, object]]] = mapped_column(JSON, default=list, nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(100))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RAGModelComparison(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "rag_model_comparisons"
    __table_args__ = (
        Index("ix_rag_model_comparison_workspace_created", "workspace_id", "created_at"),
        Index(
            "ix_rag_model_comparison_owner_created",
            "workspace_id",
            "created_by_user_id",
            "created_at",
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    query: Mapped[str] = mapped_column(Text, nullable=False)
    strategy: Mapped[str] = mapped_column(String(16), nullable=False)
    top_k: Mapped[int] = mapped_column(Integer, nullable=False)
    prompt_template_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "rag_prompt_templates.id",
            name="fk_rag_model_comparison_prompt_template",
            ondelete="SET NULL",
        ),
    )
    knowledge_base_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    evidence: Mapped[list[dict[str, object]]] = mapped_column(JSON, nullable=False)
    results: Mapped[list[dict[str, object]]] = mapped_column(JSON, default=list, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="running", nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(100))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
