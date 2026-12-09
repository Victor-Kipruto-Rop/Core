"""Grant storage connection permissions to existing system roles.

Revision ID: c9d8e7f6a5b4
Revises: b8e3f1a2c4d5
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision: str = "c9d8e7f6a5b4"
down_revision: str | None = "b8e3f1a2c4d5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_PERMISSIONS = (
    ("storage.connections.read", "Read storage connections", "read"),
    ("storage.connections.manage", "Manage storage connections", "manage"),
)


def upgrade() -> None:
    connection = op.get_bind()
    now = datetime.now(UTC)
    for key, name, action in _PERMISSIONS:
        permission_id = connection.execute(
            sa.text("SELECT id FROM permissions WHERE key = :key"), {"key": key}
        ).scalar_one_or_none()
        if permission_id is None:
            permission_id = uuid4()
            connection.execute(
                sa.text(
                    "INSERT INTO permissions (id, key, name, resource_type, action, created_at) "
                    "VALUES (:id, :key, :name, 'storage', :action, :created_at)"
                ),
                {
                    "id": permission_id,
                    "key": key,
                    "name": name,
                    "action": action,
                    "created_at": now,
                },
            )
        role_keys = (
            ("owner", "administrator", "data_engineer", "analyst", "ai_developer", "viewer")
            if action == "read"
            else ("owner", "administrator", "data_engineer")
        )
        for role_key in role_keys:
            connection.execute(
                sa.text(
                    "INSERT INTO role_permissions (role_id, permission_id, created_at) "
                    "SELECT id, :permission_id, :created_at FROM roles "
                    "WHERE key = :role_key AND workspace_id IS NULL "
                    "ON CONFLICT (role_id, permission_id) DO NOTHING"
                ),
                {"permission_id": permission_id, "created_at": now, "role_key": role_key},
            )


def downgrade() -> None:
    connection = op.get_bind()
    for key, _, _ in _PERMISSIONS:
        connection.execute(sa.text("DELETE FROM permissions WHERE key = :key"), {"key": key})
