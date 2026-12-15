"""Add organization workspaces and invitation rejection state.

Revision ID: ae17f6a8b9c0
Revises: ad16e5f6a7b8
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "ae17f6a8b9c0"
down_revision: str | None = "ad16e5f6a7b8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "workspaces",
        sa.Column(
            "workspace_type",
            sa.String(length=32),
            server_default="individual",
            nullable=False,
        ),
    )
    op.add_column(
        "workspaces",
        sa.Column("organization_profile", postgresql.JSON(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "workspace_invitations",
        sa.Column("rejected_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.alter_column("workspaces", "workspace_type", server_default=None)
    op.execute(
        sa.text(
            """
            INSERT INTO permissions
                (id, key, name, description, resource_type, action, created_at)
            VALUES
                (gen_random_uuid(), 'workspace.delete', 'Request workspace deletion',
                 'Soft-delete the current workspace', 'workspace', 'delete', CURRENT_TIMESTAMP),
                (gen_random_uuid(), 'workspace.transfer_ownership',
                 'Transfer workspace ownership',
                 'Transfer ownership to an active workspace member',
                 'workspace', 'transfer_ownership', CURRENT_TIMESTAMP)
            ON CONFLICT (key) DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO role_permissions (role_id, permission_id, created_at)
            SELECT roles.id, permissions.id, CURRENT_TIMESTAMP
            FROM roles
            CROSS JOIN permissions
            WHERE roles.workspace_id IS NULL
              AND roles.key = 'owner'
              AND permissions.key IN ('workspace.delete', 'workspace.transfer_ownership')
            ON CONFLICT (role_id, permission_id) DO NOTHING
            """
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            """
            DELETE FROM role_permissions
            WHERE permission_id IN (
                SELECT id FROM permissions
                WHERE key IN ('workspace.delete', 'workspace.transfer_ownership')
            )
            """
        )
    )
    op.execute(
        sa.text(
            """
            DELETE FROM permissions
            WHERE key IN ('workspace.delete', 'workspace.transfer_ownership')
            """
        )
    )
    op.drop_column("workspace_invitations", "rejected_at")
    op.drop_column("workspaces", "organization_profile")
    op.drop_column("workspaces", "workspace_type")
