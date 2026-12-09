import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class SourceStream(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "source_streams"
    __table_args__ = (
        UniqueConstraint("workspace_id", "data_source_id", "name", name="uq_source_stream_name"),
        Index("ix_source_stream_workspace_source", "workspace_id", "data_source_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    selected: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    cursor_field: Mapped[str | None] = mapped_column(String(255))
    primary_key_fields: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    latest_schema_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    metadata_: Mapped[dict[str, object]] = mapped_column(
        "metadata", JSON, default=dict, nullable=False
    )


class SchemaVersion(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "schema_versions"
    __table_args__ = (
        UniqueConstraint("source_stream_id", "version", name="uq_schema_version_stream"),
        Index("ix_schema_version_workspace_stream", "workspace_id", "source_stream_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    source_stream_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("source_streams.id", ondelete="CASCADE"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    schema_definition: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class IngestionRun(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "ingestion_runs"
    __table_args__ = (
        Index(
            "ix_ingestion_run_workspace_source_created",
            "workspace_id",
            "data_source_id",
            "created_at",
        ),
        Index("ix_ingestion_run_workspace_status", "workspace_id", "status"),
        Index(
            "uq_ingestion_run_active_manual_source",
            "workspace_id",
            "data_source_id",
            unique=True,
            postgresql_where=text("status IN ('queued', 'running') AND trigger_type <> 'webhook'"),
        ),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    trigger_type: Mapped[str] = mapped_column(String(32), default="manual", nullable=False)
    mode: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="queued", nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    records_extracted: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    batches_written: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_summary: Mapped[str | None] = mapped_column(String(2000))
    error_retryable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    checkpoint_snapshot: Mapped[dict[str, object]] = mapped_column(
        JSON, default=dict, nullable=False
    )


class IngestionBatch(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "ingestion_batches"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "data_source_id",
            "idempotency_key",
            name="uq_ingestion_batch_idempotency",
        ),
        Index("ix_ingestion_batch_workspace_run", "workspace_id", "ingestion_run_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    ingestion_run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ingestion_runs.id", ondelete="CASCADE"), nullable=False
    )
    stream_name: Mapped[str] = mapped_column(String(255), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False)
    record_count: Mapped[int] = mapped_column(Integer, nullable=False)
    payload: Mapped[list[dict[str, object]]] = mapped_column(JSON, nullable=False)
    raw_manifest_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("raw_object_manifests.id", ondelete="SET NULL")
    )


class SchemaChangeEvent(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "schema_change_events"
    __table_args__ = (
        Index(
            "ix_schema_change_workspace_source_created",
            "workspace_id",
            "data_source_id",
            "created_at",
        ),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    source_stream_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("source_streams.id", ondelete="CASCADE"), nullable=False
    )
    previous_version: Mapped[int | None] = mapped_column(Integer)
    current_version: Mapped[int] = mapped_column(Integer, nullable=False)
    change_type: Mapped[str] = mapped_column(String(32), nullable=False)
    changes: Mapped[list[dict[str, object]]] = mapped_column(JSON, default=list, nullable=False)


class WebhookReceipt(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "webhook_receipts"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "data_source_id",
            "idempotency_key",
            name="uq_webhook_receipt_idempotency",
        ),
        Index("ix_webhook_receipt_workspace_source", "workspace_id", "data_source_id"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    idempotency_key: Mapped[str] = mapped_column(String(255), nullable=False)
    payload_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    record_count: Mapped[int] = mapped_column(Integer, nullable=False)
    ingestion_run_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ingestion_runs.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column(String(32), default="accepted", nullable=False)


class RawObjectManifest(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "raw_object_manifests"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id", "data_source_id", "object_key", name="uq_raw_manifest_object"
        ),
        Index(
            "ix_raw_manifest_workspace_source_created",
            "workspace_id",
            "data_source_id",
            "created_at",
        ),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False
    )
    ingestion_run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ingestion_runs.id", ondelete="CASCADE"), nullable=False
    )
    object_key: Mapped[str] = mapped_column(String(1024), nullable=False)
    storage_backend: Mapped[str] = mapped_column(String(32), nullable=False)
    content_type: Mapped[str] = mapped_column(String(255), nullable=False)
    byte_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    checksum_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    record_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
