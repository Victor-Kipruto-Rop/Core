"""Anonymous feedback submitted from public documentation pages."""

from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database.base import Base, UUIDMixin


class DocumentationFeedback(Base, UUIDMixin):
    __tablename__ = "documentation_feedback"
    __table_args__ = (
        Index(
            "ix_documentation_feedback_page_created",
            "page_slug",
            "created_at",
        ),
        Index("ix_documentation_feedback_created", "created_at"),
    )

    page_slug: Mapped[str] = mapped_column(String(160), nullable=False)
    page_version: Mapped[str] = mapped_column(String(32), nullable=False)
    helpful: Mapped[bool] = mapped_column(Boolean, nullable=False)
    reasons: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    details: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
