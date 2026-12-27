"""Add project lifecycle, access grants, and environments.

Revision ID: b1c2d3e4f5a6
Revises: f0e1d2c3b4a5
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b1c2d3e4f5a6"
down_revision: str | None = "f0e1d2c3b4a5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | None = None

PROJECT_PERMISSIONS = (
    ("projects.read", "Read projects", "projects", "read"),
    ("projects.create", "Create projects", "projects", "create"),
    ("projects.update", "Update projects", "projects", "update"),
    ("projects.archive", "Archive projects", "projects", "archive"),
    ("projects.delete", "Delete projects", "projects", "delete"),
    ("projects.members.manage", "Manage project access", "projects", "members_manage"),
    ("environments.read", "Read project environments", "environments", "read"),
    ("environments.manage", "Manage project environments", "environments", "manage"),
    (
        "environment_variables.manage",
        "Manage environment variables",
        "environment_variables",
        "manage",
    ),
    ("project_resources.manage", "Manage project resource limits", "project_resources", "manage"),
)


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("status", sa.String(length=16), server_default="active", nullable=False),
    )
    op.add_column("projects", sa.Column("archived_at", sa.DateTime(timezone=True)))
    op.create_check_constraint(
        "valid_project_status",
        "projects",
        "status IN ('active', 'archived')",
    )

    op.create_table(
        "project_members",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("membership_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("granted_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "role IN ('admin', 'editor', 'viewer')",
            name="valid_project_member_role",
        ),
        sa.ForeignKeyConstraint(
            ["granted_by"],
            ["users.id"],
            name="fk_project_members_granted_by_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["membership_id"],
            ["workspace_memberships.id"],
            name="fk_project_members_membership_id_workspace_memberships",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_project_members_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_project_members"),
        sa.UniqueConstraint(
            "project_id",
            "membership_id",
            name="uq_project_member_membership",
        ),
    )
    op.create_index("ix_project_member_project", "project_members", ["project_id"])

    op.create_table(
        "project_environments",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=16), nullable=False),
        sa.Column("configuration", sa.JSON(), nullable=False),
        sa.Column("cpu_millis", sa.Integer(), nullable=True),
        sa.Column("memory_mb", sa.Integer(), nullable=True),
        sa.Column("storage_mb", sa.Integer(), nullable=True),
        sa.Column("max_concurrent_runs", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "name IN ('development', 'staging', 'production')",
            name="valid_project_environment_name",
        ),
        sa.CheckConstraint(
            "cpu_millis IS NULL OR cpu_millis BETWEEN 1 AND 64000",
            name="valid_env_cpu",
        ),
        sa.CheckConstraint(
            "memory_mb IS NULL OR memory_mb BETWEEN 1 AND 1048576",
            name="valid_env_memory",
        ),
        sa.CheckConstraint(
            "storage_mb IS NULL OR storage_mb BETWEEN 1 AND 10485760",
            name="valid_env_storage",
        ),
        sa.CheckConstraint(
            "max_concurrent_runs IS NULL OR max_concurrent_runs BETWEEN 1 AND 1000",
            name="valid_env_concurrency",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_project_environments_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_project_environments"),
        sa.UniqueConstraint(
            "project_id",
            "name",
            name="uq_project_environment_name",
        ),
    )
    op.create_index(
        "ix_project_environment_project",
        "project_environments",
        ["project_id"],
    )

    op.create_table(
        "project_environment_variables",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("environment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("encrypted_value", sa.Text(), nullable=False),
        sa.Column("encryption_key_version", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["environment_id"],
            ["project_environments.id"],
            name="fk_env_variables_environment_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_project_environment_variables"),
        sa.UniqueConstraint(
            "environment_id",
            "name",
            name="uq_project_environment_variable",
        ),
    )
    op.create_index(
        "ix_project_environment_variable_environment",
        "project_environment_variables",
        ["environment_id"],
    )

    op.execute(
        sa.text(
            """
            INSERT INTO project_environments
                (id, project_id, name, configuration, created_at, updated_at)
            SELECT gen_random_uuid(), projects.id, environments.name, '{}'::json,
                   CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            FROM projects
            CROSS JOIN (
                VALUES ('development'), ('staging'), ('production')
            ) AS environments(name)
            ON CONFLICT (project_id, name) DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO project_members
                (id, project_id, membership_id, role, granted_by, created_at, updated_at)
            SELECT gen_random_uuid(), projects.id, memberships.id, 'admin',
                   projects.created_by, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            FROM projects
            JOIN workspace_memberships AS memberships
              ON memberships.workspace_id = projects.workspace_id
             AND memberships.user_id = projects.created_by
             AND memberships.status = 'active'
             AND memberships.suspended_at IS NULL
            ON CONFLICT (project_id, membership_id) DO NOTHING
            """
        )
    )

    bind = op.get_bind()
    permission_ids: dict[str, object] = {}
    for key, name, resource_type, action in PROJECT_PERMISSIONS:
        permission_id = bind.scalar(
            sa.text("SELECT id FROM permissions WHERE key = :key"),
            {"key": key},
        )
        if permission_id is None:
            permission_id = uuid4()
            bind.execute(
                sa.text(
                    "INSERT INTO permissions "
                    "(id, key, name, resource_type, action, created_at) "
                    "VALUES (:id, :key, :name, :resource_type, :action, :created_at)"
                ),
                {
                    "id": permission_id,
                    "key": key,
                    "name": name,
                    "resource_type": resource_type,
                    "action": action,
                    "created_at": datetime.now(UTC),
                },
            )
        permission_ids[key] = permission_id

    role_permissions = {
        "owner": tuple(permission_ids),
        "administrator": tuple(permission_ids),
        "data_engineer": (
            "projects.read",
            "projects.create",
            "projects.update",
            "environments.read",
            "environments.manage",
            "environment_variables.manage",
            "project_resources.manage",
        ),
        "analyst": ("projects.read", "environments.read"),
        "ai_developer": ("projects.read", "environments.read"),
        "viewer": ("projects.read", "environments.read"),
    }
    for role_key, keys in role_permissions.items():
        role_id = bind.scalar(
            sa.text("SELECT id FROM roles WHERE workspace_id IS NULL AND key = :role_key"),
            {"role_key": role_key},
        )
        if role_id is None:
            continue
        for key in keys:
            bind.execute(
                sa.text(
                    "INSERT INTO role_permissions (role_id, permission_id, created_at) "
                    "VALUES (:role_id, :permission_id, :created_at) "
                    "ON CONFLICT (role_id, permission_id) DO NOTHING"
                ),
                {
                    "role_id": role_id,
                    "permission_id": permission_ids[key],
                    "created_at": datetime.now(UTC),
                },
            )


def downgrade() -> None:
    bind = op.get_bind()
    permission_keys = tuple(key for key, *_ in PROJECT_PERMISSIONS)
    bind.execute(
        sa.text(
            "DELETE FROM role_permissions WHERE permission_id IN "
            "(SELECT id FROM permissions WHERE key = ANY(:keys))"
        ),
        {"keys": list(permission_keys)},
    )
    bind.execute(
        sa.text("DELETE FROM permissions WHERE key = ANY(:keys)"),
        {"keys": list(permission_keys)},
    )
    op.drop_index(
        "ix_project_environment_variable_environment",
        table_name="project_environment_variables",
    )
    op.drop_table("project_environment_variables")
    op.drop_index("ix_project_environment_project", table_name="project_environments")
    op.drop_table("project_environments")
    op.drop_index("ix_project_member_project", table_name="project_members")
    op.drop_table("project_members")
    op.drop_constraint("valid_project_status", "projects", type_="check")
    op.drop_column("projects", "archived_at")
    op.drop_column("projects", "status")
