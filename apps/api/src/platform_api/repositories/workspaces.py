from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.core import Workspace, WorkspaceMembership


class WorkspaceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(
        self, page: int, page_size: int, search: str | None
    ) -> tuple[list[Workspace], int]:
        statement = select(Workspace).where(Workspace.deleted_at.is_(None))
        count_statement = (
            select(func.count()).select_from(Workspace).where(Workspace.deleted_at.is_(None))
        )
        if search:
            pattern = f"%{search}%"
            statement = statement.where(Workspace.name.ilike(pattern))
            count_statement = count_statement.where(Workspace.name.ilike(pattern))
        statement = (
            statement.order_by(Workspace.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self.session.execute(statement)).scalars().all()
        total = int((await self.session.execute(count_statement)).scalar_one())
        return list(rows), total

    async def list_for_user(
        self,
        user_id: UUID,
        page: int,
        page_size: int,
        search: str | None,
    ) -> tuple[list[Workspace], int]:
        statement = (
            select(Workspace)
            .join(WorkspaceMembership, WorkspaceMembership.workspace_id == Workspace.id)
            .where(
                WorkspaceMembership.user_id == user_id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
                Workspace.deleted_at.is_(None),
            )
        )
        count_statement = (
            select(func.count())
            .select_from(Workspace)
            .join(WorkspaceMembership, WorkspaceMembership.workspace_id == Workspace.id)
            .where(
                WorkspaceMembership.user_id == user_id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
                Workspace.deleted_at.is_(None),
            )
        )
        if search:
            pattern = f"%{search}%"
            statement = statement.where(Workspace.name.ilike(pattern))
            count_statement = count_statement.where(Workspace.name.ilike(pattern))
        rows = (
            (
                await self.session.execute(
                    statement.order_by(Workspace.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        total = int((await self.session.execute(count_statement)).scalar_one())
        return list(rows), total

    async def get(self, workspace_id: UUID) -> Workspace | None:
        return await self.session.scalar(
            select(Workspace).where(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
        )

    async def get_by_slug(self, slug: str) -> Workspace | None:
        return await self.session.scalar(select(Workspace).where(Workspace.slug == slug))

    async def add(self, workspace: Workspace) -> Workspace:
        self.session.add(workspace)
        await self.session.flush()
        return workspace
