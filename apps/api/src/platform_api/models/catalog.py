import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, TimestampMixin, UUIDMixin


class DatasetFieldClassification(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "dataset_field_classifications"
    __table_args__ = (
        CheckConstraint(
            "classification IN ('public', 'internal', 'confidential', 'restricted')",
            name="valid_field_classification",
        ),
        UniqueConstraint(
            "workspace_id",
            "dataset_id",
            "field_name",
            name="uq_dataset_field_classification",
        ),
        Index("ix_field_classification_workspace_dataset", "workspace_id", "dataset_id"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    dataset_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False
    )
    field_name: Mapped[str] = mapped_column(String(255), nullable=False)
    classification: Mapped[str] = mapped_column(String(32), nullable=False)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class GlossaryTerm(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "glossary_terms"
    __table_args__ = (
        UniqueConstraint("workspace_id", "term_key", name="uq_glossary_term_workspace_key"),
        Index("ix_glossary_terms_workspace_dataset", "workspace_id", "dataset_id"),
        Index("ix_glossary_terms_search", "search_vector", postgresql_using="gin"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    term: Mapped[str] = mapped_column(String(255), nullable=False)
    term_key: Mapped[str] = mapped_column(String(255), nullable=False)
    definition: Mapped[str] = mapped_column(Text, nullable=False)
    dataset_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("datasets.id", ondelete="SET NULL")
    )
    field_name: Mapped[str | None] = mapped_column(String(255))
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed(
            "to_tsvector('simple', coalesce(term, '') || ' ' || coalesce(definition, ''))",
            persisted=True,
        ),
        nullable=False,
    )
