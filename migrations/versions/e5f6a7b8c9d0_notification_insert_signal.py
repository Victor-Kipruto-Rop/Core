"""Publish notification inserts to authenticated SSE listeners.

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
"""

from collections.abc import Sequence

from alembic import op

revision: str = "e5f6a7b8c9d0"
down_revision: str | None = "d4e5f6a7b8c9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION notify_notification_inserted() RETURNS trigger AS $$
        BEGIN
            PERFORM pg_notify(
                'notification_created',
                NEW.workspace_id::text || ':' || NEW.user_id::text
            );
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER notification_inserted_signal
        AFTER INSERT ON notifications
        FOR EACH ROW EXECUTE FUNCTION notify_notification_inserted()
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER notification_inserted_signal ON notifications")
    op.execute("DROP FUNCTION notify_notification_inserted()")
