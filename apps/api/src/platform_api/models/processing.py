import uuid
from datetime import datetime

from sqlalchemy import JSON, BigInteger, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class ProcessingRun(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "processing_runs"
    __table_args__ = (
        Index("ix_processing_run_workspace_created", "workspace_id", "created_at"),
        Index("ix_processing_run_workspace_status", "workspace_id", "status"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    pipeline_run_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("pipeline_runs.id", ondelete="SET NULL"),
    )
    dataset_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("datasets.id", ondelete="SET NULL"),
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    transform_contract: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)
    quality_rules: Mapped[list[dict[str, object]]] = mapped_column(JSON, nullable=False)
    input_record_count: Mapped[int] = mapped_column(BigInteger, nullable=False)
    valid_record_count: Mapped[int] = mapped_column(BigInteger, nullable=False)
    quarantine_record_count: Mapped[int] = mapped_column(BigInteger, nullable=False)
    output_uri: Mapped[str | None] = mapped_column(String(1000))
    quarantine_uri: Mapped[str | None] = mapped_column(String(1000))
    output_checksum: Mapped[str | None] = mapped_column(String(64))
    quality_errors: Mapped[list[dict[str, object]]] = mapped_column(
        JSON,
        default=list,
        nullable=False,
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_summary: Mapped[str | None] = mapped_column(String(2000))


class QuarantineRecord(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "quarantine_records"
    __table_args__ = (Index("ix_quarantine_workspace_run", "workspace_id", "processing_run_id"),)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    processing_run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("processing_runs.id", ondelete="CASCADE"),
        nullable=False,
    )
    source_record_index: Mapped[int] = mapped_column(Integer, nullable=False)
    failed_rules: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    record_payload: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)
