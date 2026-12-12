"""Durable Phase 12 metadata. Vector values live only in Qdrant."""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class KnowledgeBase(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "knowledge_bases"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_kb_workspace_name"),)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(String(2000), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)
    provider: Mapped[str] = mapped_column(String(24), nullable=False)
    model: Mapped[str] = mapped_column(String(255), nullable=False)
    dimension: Mapped[int] = mapped_column(Integer, nullable=False)
    external_embedding_authorized: Mapped[bool] = mapped_column(default=False, nullable=False)
    cost_per_million_tokens_micros: Mapped[int] = mapped_column(
        Integer, default=20_000, nullable=False
    )
    chunk_size: Mapped[int] = mapped_column(Integer, default=800, nullable=False)
    chunk_overlap: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    chunking_strategy: Mapped[str] = mapped_column(String(24), default="fixed", nullable=False)
    semantic_similarity_threshold: Mapped[float] = mapped_column(default=0.72, nullable=False)
    collection: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VectorModelMigration(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "vector_model_migrations"
    __table_args__ = (
        UniqueConstraint("target_collection", name="uq_vector_model_migration_collection"),
        Index(
            "uq_vector_model_migration_active",
            "knowledge_base_id",
            unique=True,
            postgresql_where=text("status IN ('pending', 'building')"),
        ),
        Index("ix_vector_model_migration_workspace_created", "workspace_id", "created_at"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    knowledge_base_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_bases.id", ondelete="CASCADE"), nullable=False
    )
    requested_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    source_collection: Mapped[str] = mapped_column(String(128), nullable=False)
    target_collection: Mapped[str] = mapped_column(String(128), nullable=False)
    target_provider: Mapped[str] = mapped_column(String(24), nullable=False)
    target_model: Mapped[str] = mapped_column(String(255), nullable=False)
    target_dimension: Mapped[int] = mapped_column(Integer, nullable=False)
    target_external_embedding_authorized: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
    target_cost_per_million_tokens_micros: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False
    )
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    total_points: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    processed_points: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(100))
    cleanup_status: Mapped[str] = mapped_column(String(16), default="not_needed", nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class IndexedDocument(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "indexed_documents"
    __table_args__ = (
        UniqueConstraint(
            "knowledge_base_id", "storage_object_id", name="uq_indexed_document_object"
        ),
        Index("ix_indexed_document_workspace_kb", "workspace_id", "knowledge_base_id"),
        Index("ix_indexed_document_owner_user", "owner_user_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    knowledge_base_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_bases.id", ondelete="CASCADE"), nullable=False
    )
    storage_object_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("storage_objects.id", ondelete="RESTRICT"), nullable=False
    )
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    content_hash: Mapped[str | None] = mapped_column(String(64))
    version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    byte_size: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(100))


class IndexedDocumentGrant(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "indexed_document_grants"
    __table_args__ = (
        UniqueConstraint("document_id", "user_id", name="uq_indexed_document_grant_user"),
        Index("ix_indexed_document_grant_workspace_user", "workspace_id", "user_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("indexed_documents.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )


class IndexedChunk(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "indexed_chunks"
    __table_args__ = (
        UniqueConstraint(
            "document_id", "version", "ordinal", name="uq_indexed_chunk_version_ordinal"
        ),
        Index("ix_indexed_chunks_search_vector", "search_vector", postgresql_using="gin"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("indexed_documents.id", ondelete="CASCADE"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    source_start: Mapped[int] = mapped_column(Integer, nullable=False)
    source_end: Mapped[int] = mapped_column(Integer, nullable=False)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('simple', text)", persisted=True),
        nullable=False,
    )


class IndexingJob(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "indexing_jobs"
    __table_args__ = (Index("ix_indexing_job_workspace_status", "workspace_id", "status"),)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    knowledge_base_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_bases.id", ondelete="CASCADE"), nullable=False
    )
    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("indexed_documents.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    processed_chunks: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_chunks: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(100))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class IndexSnapshot(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "index_snapshots"
    __table_args__ = (
        UniqueConstraint("knowledge_base_id", "snapshot_name", name="uq_index_snapshot_name"),
        Index("ix_index_snapshot_workspace_kb", "workspace_id", "knowledge_base_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    knowledge_base_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_bases.id", ondelete="CASCADE"), nullable=False
    )
    snapshot_name: Mapped[str] = mapped_column(String(255), nullable=False)
    point_count: Mapped[int] = mapped_column(BigInteger, nullable=False)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    checksum: Mapped[str | None] = mapped_column(String(128))
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )


class EmbeddingUsage(Base, UUIDMixin):
    __tablename__ = "embedding_usage"
    __table_args__ = (
        Index("ix_embedding_usage_workspace_created", "workspace_id", "created_at"),
        Index("ix_embedding_usage_kb_created", "knowledge_base_id", "created_at"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    knowledge_base_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_bases.id", ondelete="CASCADE"), nullable=False
    )
    job_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("indexing_jobs.id", ondelete="SET NULL")
    )
    provider: Mapped[str] = mapped_column(String(24), nullable=False)
    model: Mapped[str] = mapped_column(String(255), nullable=False)
    input_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False)
    cost_micros: Mapped[int] = mapped_column(BigInteger, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="reserved", nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
