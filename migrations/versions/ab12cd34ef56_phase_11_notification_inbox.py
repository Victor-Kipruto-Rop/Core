"""Add a persistent workspace notification inbox.

Revision ID: ab12cd34ef56
Revises: 91f2a4b8c6d0
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "ab12cd34ef56"
down_revision: str | None = "91f2a4b8c6d0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("outbox_event_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.String(length=1000), nullable=False),
        sa.Column("resource_path", sa.String(length=500), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["outbox_event_id"], ["outbox_events.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("outbox_event_id", "user_id", name="uq_notification_outbox_recipient"),
        sa.CheckConstraint(
            "severity IN ('informational', 'warning', 'error', 'critical')",
            name="ck_notifications_valid_severity",
        ),
    )
    op.create_index(
        "ix_notification_user_workspace_created",
        "notifications",
        ["user_id", "workspace_id", "created_at"],
    )
    op.create_index(
        "ix_notification_user_workspace_unread",
        "notifications",
        ["user_id", "workspace_id", "read_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_notification_user_workspace_unread", table_name="notifications")
    op.drop_index("ix_notification_user_workspace_created", table_name="notifications")
    op.drop_table("notifications")
