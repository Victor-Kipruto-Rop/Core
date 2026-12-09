"""Add recipient notification list and unread indexes.

Revision ID: f1g2h3i4j5k6
Revises: e5f6a7b8c9d0
"""

from collections.abc import Sequence

from alembic import op

revision: str = "f1g2h3i4j5k6"
down_revision: str | None = "e5f6a7b8c9d0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE INDEX ix_notification_workspace_recipient_created
        ON notifications (workspace_id, user_id, archived_at, created_at DESC)
        """
    )
    op.execute(
        """
        CREATE INDEX ix_notification_workspace_recipient_unread
        ON notifications (workspace_id, user_id, created_at DESC)
        WHERE read_at IS NULL AND archived_at IS NULL
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX ix_notification_workspace_recipient_unread")
    op.execute("DROP INDEX ix_notification_workspace_recipient_created")
