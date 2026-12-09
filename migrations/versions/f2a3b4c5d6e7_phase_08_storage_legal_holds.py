"""Add workspace object legal holds with privileged management permission.

Revision ID: f2a3b4c5d6e7
Revises: e1f2a3b4c5d6
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision: str = "f2a3b4c5d6e7"
down_revision: str | None = "e1f2a3b4c5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "storage_legal_holds",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("object_id", sa.UUID(), nullable=False),
        sa.Column("reason", sa.String(length=2000), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="active", nullable=False),
        sa.Column("placed_by", sa.UUID(), nullable=True),
        sa.Column("released_by", sa.UUID(), nullable=True),
        sa.Column("release_reason", sa.String(length=2000), nullable=True),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["object_id"], ["storage_objects.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["placed_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["released_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_storage_legal_holds")),
        sa.CheckConstraint(
            "status IN ('active', 'released')",
            name=op.f("ck_storage_legal_holds_legal_hold_status"),
        ),
    )
    op.create_index(
        "ix_storage_legal_hold_object_status", "storage_legal_holds", ["object_id", "status"]
    )
    op.create_index(
        "ix_storage_legal_hold_workspace_status", "storage_legal_holds", ["workspace_id", "status"]
    )
    connection = op.get_bind()
    permission_id = connection.execute(
        sa.text("SELECT id FROM permissions WHERE key = 'storage.holds.manage'")
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if permission_id is None:
        permission_id = uuid4()
        connection.execute(
            sa.text(
                "INSERT INTO permissions (id, key, name, resource_type, action, created_at) "
                "VALUES (:id, 'storage.holds.manage', 'Manage storage legal holds', "
                "'storage', 'manage', :created_at)"
            ),
            {"id": permission_id, "created_at": now},
        )
    for role_key in ("owner", "administrator"):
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
    connection.execute(sa.text("DELETE FROM permissions WHERE key = 'storage.holds.manage'"))
    op.drop_index("ix_storage_legal_hold_workspace_status", table_name="storage_legal_holds")
    op.drop_index("ix_storage_legal_hold_object_status", table_name="storage_legal_holds")
    op.drop_table("storage_legal_holds")
