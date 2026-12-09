import uuid

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    Computed,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class Dataset(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "datasets"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_dataset_workspace_name"),
        Index("ix_dataset_workspace_status", "workspace_id", "status"),
        Index("ix_datasets_catalog_search", "catalog_search_vector", postgresql_using="gin"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    data_source_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    business_domain: Mapped[str | None] = mapped_column(String(255))
    catalog_tags: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    catalog_search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed(
            "to_tsvector('simple', coalesce(name, '') || ' ' || "
            "coalesce(description, '') || ' ' || coalesce(business_domain, '') || ' ' || "
            "coalesce(catalog_tags::text, '') || ' ' || "
            "coalesce(schema_definition::text, ''))",
            persisted=True,
        ),
        nullable=False,
    )
    dataset_type: Mapped[str] = mapped_column(String(32), default="tabular", nullable=False)
    storage_layer: Mapped[str] = mapped_column(String(32), nullable=False)
    storage_uri: Mapped[str | None] = mapped_column(String(1000))
    schema_definition: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    record_count: Mapped[int | None] = mapped_column(BigInteger)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    classification: Mapped[str] = mapped_column(String(32), default="internal", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="registered", nullable=False)


class DatasetVersion(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "dataset_versions"
    __table_args__ = (
        UniqueConstraint("dataset_id", "version_number", name="uq_dataset_version_number"),
        CheckConstraint(
            "publication_status IN "
            "('PENDING','WRITING','VERIFYING','COMMITTING','COMMITTED','FAILED','CANCELLED','DELETING','DELETED','committed')",
            name="ck_dataset_version_publication_status",
        ),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    dataset_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False
    )
    version_number: Mapped[int] = mapped_column(BigInteger, nullable=False)
    pipeline_run_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("pipeline_runs.id", ondelete="SET NULL")
    )
    storage_uri: Mapped[str | None] = mapped_column(String(1000))
    schema_definition: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    profile_summary: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    checksum: Mapped[str | None] = mapped_column(String(128))
    record_count: Mapped[int | None] = mapped_column(BigInteger)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    storage_connection_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("storage_connections.id", ondelete="SET NULL"),
    )
    storage_layer: Mapped[str | None] = mapped_column(String(32))
    publication_status: Mapped[str] = mapped_column(String(32), default="committed", nullable=False)
    manifest_reference: Mapped[str | None] = mapped_column(String(1024))
    object_count: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    physical_size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    parent_version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("dataset_versions.id", ondelete="SET NULL"),
    )
    integrity_status: Mapped[str] = mapped_column(String(32), default="unknown", nullable=False)
