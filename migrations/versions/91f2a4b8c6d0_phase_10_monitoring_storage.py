"""Persist monitoring incidents, alert actions, and workspace permissions.

Revision ID: 91f2a4b8c6d0
Revises: a6b7c8d9e0f1
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "91f2a4b8c6d0"
down_revision: str | None = "a6b7c8d9e0f1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "monitoring_incidents",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("fingerprint", sa.String(length=128), nullable=False),
        sa.Column("alert_name", sa.String(length=255), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("summary", sa.String(length=500), nullable=False),
        sa.Column("description", sa.String(length=2000), nullable=True),
        sa.Column("labels", sa.JSON(), nullable=False),
        sa.Column("annotations", sa.JSON(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source", "fingerprint", name="uq_monitoring_incident_fingerprint"),
        sa.CheckConstraint(
            "status IN ('firing', 'resolved')",
            name="ck_monitoring_incidents_valid_status",
        ),
    )
    op.create_index(
        "ix_monitoring_incident_workspace_status_started",
        "monitoring_incidents",
        ["workspace_id", "status", "started_at"],
    )
    op.create_table(
        "monitoring_actions",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("alert_fingerprint", sa.String(length=128), nullable=False),
        sa.Column("alert_name", sa.String(length=255), nullable=False),
        sa.Column("silence_id", sa.String(length=128), nullable=True),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("action", sa.String(length=32), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("request_id", sa.String(length=64), nullable=True),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "action IN ('acknowledged', 'silenced', 'unsilenced')",
            name="ck_monitoring_actions_valid_action",
        ),
    )
    op.create_index(
        "ix_monitoring_action_workspace_alert_created",
        "monitoring_actions",
        ["workspace_id", "alert_fingerprint", "created_at"],
    )

    connection = op.get_bind()
    existing = connection.execute(
        sa.text("SELECT id FROM permissions WHERE key = :key"),
        {"key": "monitoring.read"},
    ).scalar_one_or_none()
    if existing is None:
        connection.execute(
            sa.text(
                """
                INSERT INTO permissions
                    (id, key, name, description, resource_type, action, created_at)
                VALUES
                    (:id, 'monitoring.read', 'Read workspace monitoring',
                     'Read workspace-scoped monitoring data', 'monitoring', 'read', :created_at)
                """
            ),
            {"id": uuid.uuid4(), "created_at": datetime.now(UTC)},
        )
    existing = connection.execute(
        sa.text("SELECT id FROM permissions WHERE key = :key"),
        {"key": "monitoring.alerts.manage"},
    ).scalar_one_or_none()
    if existing is None:
        connection.execute(
            sa.text(
                """
                INSERT INTO permissions
                    (id, key, name, description, resource_type, action, created_at)
                VALUES
                    (:id, 'monitoring.alerts.manage', 'Acknowledge workspace alerts',
                     'Acknowledge alerts in the current workspace',
                     'monitoring', 'alerts_manage', :created_at)
                """
            ),
            {"id": uuid.uuid4(), "created_at": datetime.now(UTC)},
        )
    permission_ids = {
        key: connection.execute(
            sa.text("SELECT id FROM permissions WHERE key = :key"),
            {"key": key},
        ).scalar_one()
        for key in ("monitoring.read", "monitoring.alerts.manage")
    }
    roles = connection.execute(
        sa.text(
            """
            SELECT id, key
            FROM roles
            WHERE workspace_id IS NULL
              AND key IN ('owner', 'administrator', 'data_engineer',
                          'analyst', 'ai_developer', 'viewer')
            """
        )
    ).all()
    managed_roles = {"owner", "administrator", "data_engineer"}
    for role_id, role_key in roles:
        permission_keys = ["monitoring.read"]
        if role_key in managed_roles:
            permission_keys.append("monitoring.alerts.manage")
        for permission_key in permission_keys:
            relationship_exists = connection.execute(
                sa.text(
                    """
                    SELECT 1 FROM role_permissions
                    WHERE role_id = :role_id AND permission_id = :permission_id
                    """
                ),
                {"role_id": role_id, "permission_id": permission_ids[permission_key]},
            ).scalar_one_or_none()
            if relationship_exists is None:
                connection.execute(
                    sa.text(
                        """
                        INSERT INTO role_permissions (role_id, permission_id, created_at)
                        VALUES (:role_id, :permission_id, :created_at)
                        """
                    ),
                    {
                        "role_id": role_id,
                        "permission_id": permission_ids[permission_key],
                        "created_at": datetime.now(UTC),
                    },
                )


def downgrade() -> None:
    connection = op.get_bind()
    connection.execute(
        sa.text(
            """
            DELETE FROM role_permissions
            WHERE permission_id IN (
                SELECT id FROM permissions
                WHERE key IN ('monitoring.read', 'monitoring.alerts.manage')
            )
            """
        )
    )
    connection.execute(
        sa.text(
            "DELETE FROM permissions WHERE key IN ('monitoring.read', 'monitoring.alerts.manage')"
        )
    )
    op.drop_index("ix_monitoring_action_workspace_alert_created", table_name="monitoring_actions")
    op.drop_table("monitoring_actions")
    op.drop_index(
        "ix_monitoring_incident_workspace_status_started",
        table_name="monitoring_incidents",
    )
    op.drop_table("monitoring_incidents")
