"""Grant notification channel management to eligible system roles.

Revision ID: d4e5f6a7b8c9
Revises: b3c4d5e6f708
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d4e5f6a7b8c9"
down_revision: str | None = "b3c4d5e6f708"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    permissions = sa.table(
        "permissions",
        sa.column("id", postgresql.UUID(as_uuid=True)),
        sa.column("key", sa.String(length=100)),
        sa.column("name", sa.String(length=255)),
        sa.column("resource_type", sa.String(length=100)),
        sa.column("action", sa.String(length=100)),
        sa.column("created_at", sa.DateTime(timezone=True)),
    )
    roles = sa.table(
        "roles",
        sa.column("id", postgresql.UUID(as_uuid=True)),
        sa.column("workspace_id", postgresql.UUID(as_uuid=True)),
        sa.column("key", sa.String(length=100)),
        sa.column("is_system_role", sa.Boolean()),
    )
    role_permissions = sa.table(
        "role_permissions",
        sa.column("role_id", postgresql.UUID(as_uuid=True)),
        sa.column("permission_id", postgresql.UUID(as_uuid=True)),
        sa.column("created_at", sa.DateTime(timezone=True)),
    )

    permission_id = bind.scalar(
        sa.select(permissions.c.id).where(permissions.c.key == "notifications.manage")
    )
    if permission_id is None:
        permission_id = uuid4()
        bind.execute(
            sa.insert(permissions).values(
                id=permission_id,
                key="notifications.manage",
                name="Manage notification channels",
                resource_type="notifications",
                action="manage",
                created_at=datetime.now(UTC),
            )
        )

    system_role_ids = bind.scalars(
        sa.select(roles.c.id).where(
            roles.c.workspace_id.is_(None),
            roles.c.is_system_role.is_(True),
            roles.c.key.in_(("owner", "administrator", "data_engineer")),
        )
    )
    for role_id in system_role_ids:
        grant_exists = bind.scalar(
            sa.select(role_permissions.c.role_id).where(
                role_permissions.c.role_id == role_id,
                role_permissions.c.permission_id == permission_id,
            )
        )
        if grant_exists is None:
            bind.execute(
                sa.insert(role_permissions).values(
                    role_id=role_id,
                    permission_id=permission_id,
                    created_at=datetime.now(UTC),
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    permissions = sa.table(
        "permissions",
        sa.column("id", postgresql.UUID(as_uuid=True)),
        sa.column("key", sa.String(length=100)),
    )
    role_permissions = sa.table(
        "role_permissions",
        sa.column("permission_id", postgresql.UUID(as_uuid=True)),
    )
    permission_id = bind.scalar(
        sa.select(permissions.c.id).where(permissions.c.key == "notifications.manage")
    )
    if permission_id is None:
        return
    bind.execute(
        sa.delete(role_permissions).where(role_permissions.c.permission_id == permission_id)
    )
    bind.execute(sa.delete(permissions).where(permissions.c.id == permission_id))
