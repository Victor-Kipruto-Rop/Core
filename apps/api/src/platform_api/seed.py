from datetime import UTC, datetime
from typing import cast

from platform_shared import get_settings
from sqlalchemy import select

from .connectors.builtins import register_builtins
from .connectors.registry import connector_registry
from .core.auth import PERMISSIONS, ROLE_PERMISSIONS
from .database.engine import SessionFactory, dispose_engine
from .models.auth import Permission, Role, RolePermission
from .models.connector import Connector
from .models.core import User, Workspace, WorkspaceMembership


async def seed() -> None:
    settings = get_settings()
    if settings.app_env == "production":
        raise RuntimeError("Development seed data is prohibited in production")

    async with SessionFactory() as session:
        for key, name, resource_type, action in PERMISSIONS:
            existing = await session.scalar(select(Permission).where(Permission.key == key))
            if existing is None:
                session.add(
                    Permission(
                        key=key,
                        name=name,
                        resource_type=resource_type,
                        action=action,
                        created_at=datetime.now(UTC),
                    )
                )
        await session.flush()
        for key, permission_keys in ROLE_PERMISSIONS.items():
            role = await session.scalar(
                select(Role).where(Role.workspace_id.is_(None), Role.key == key)
            )
            if role is None:
                role = Role(
                    workspace_id=None,
                    key=key,
                    name=key.replace("_", " ").title(),
                    is_system_role=True,
                )
                session.add(role)
                await session.flush()
            for permission_key in permission_keys:
                permission = await session.scalar(
                    select(Permission).where(Permission.key == permission_key)
                )
                if permission is None:
                    continue
                relationship = await session.scalar(
                    select(RolePermission).where(
                        RolePermission.role_id == role.id,
                        RolePermission.permission_id == permission.id,
                    )
                )
                if relationship is None:
                    session.add(
                        RolePermission(
                            role_id=role.id,
                            permission_id=permission.id,
                            created_at=datetime.now(UTC),
                        )
                    )
        register_builtins()
        for definition in connector_registry.entries():
            existing = await session.scalar(
                select(Connector).where(Connector.key == definition.key)
            )
            if existing is None:
                existing = Connector(
                    key=definition.key, name=definition.name, category=definition.category
                )
                session.add(existing)
            existing.name = definition.name
            existing.description = definition.description
            existing.category = definition.category
            existing.version = "1"
            existing.configuration_schema = dict(definition.config_schema)
            existing.capabilities = cast(dict[str, object], definition.capabilities.as_dict())
            existing.status = definition.status

        workspace = await session.scalar(select(Workspace).where(Workspace.slug == "development"))
        if workspace is None:
            workspace = Workspace(
                name="Development", slug="development", description="Local development workspace"
            )
            session.add(workspace)
            await session.flush()

        user = await session.scalar(select(User).where(User.email == "developer@local.invalid"))
        if user is None:
            user = User(
                external_identity_id="local-development",
                email="developer@local.invalid",
                display_name="Local Developer",
            )
            session.add(user)
            await session.flush()

        membership = await session.scalar(
            select(WorkspaceMembership).where(
                WorkspaceMembership.workspace_id == workspace.id,
                WorkspaceMembership.user_id == user.id,
            )
        )
        if membership is None:
            session.add(
                WorkspaceMembership(
                    workspace_id=workspace.id,
                    user_id=user.id,
                    role="owner",
                    status="active",
                    joined_at=datetime.now(UTC),
                    onboarding_completed_at=datetime.now(UTC),
                )
            )
        else:
            role = await session.scalar(
                select(Role).where(Role.workspace_id.is_(None), Role.key == membership.role)
            )
            if role is not None:
                membership.role_id = role.id
            if membership.onboarding_completed_at is None:
                membership.onboarding_completed_at = datetime.now(UTC)
        await session.commit()
    await dispose_engine()


if __name__ == "__main__":
    import asyncio

    asyncio.run(seed())
