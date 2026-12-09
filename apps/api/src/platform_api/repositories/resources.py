from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.connector import Connector, DataSource
from ..models.pipeline import Pipeline, PipelineVersion


class ConnectorRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(self) -> list[Connector]:
        return list(
            (await self.session.execute(select(Connector).order_by(Connector.name))).scalars()
        )

    async def get(self, connector_id: UUID) -> Connector | None:
        return await self.session.scalar(select(Connector).where(Connector.id == connector_id))


class DataSourceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(
        self,
        workspace_id: UUID,
        page: int,
        page_size: int,
        search: str | None = None,
    ) -> tuple[list[DataSource], int]:
        base = select(DataSource).where(
            DataSource.workspace_id == workspace_id,
            DataSource.deleted_at.is_(None),
        )
        count = (
            select(func.count())
            .select_from(DataSource)
            .where(
                DataSource.workspace_id == workspace_id,
                DataSource.deleted_at.is_(None),
            )
        )
        if search:
            pattern = f"%{search}%"
            base = base.where(DataSource.name.ilike(pattern))
            count = count.where(DataSource.name.ilike(pattern))
        rows = (
            (
                await self.session.execute(
                    base.order_by(DataSource.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        total = int((await self.session.execute(count)).scalar_one())
        return list(rows), total

    async def get(self, workspace_id: UUID, source_id: UUID) -> DataSource | None:
        return await self.session.scalar(
            select(DataSource).where(
                DataSource.id == source_id,
                DataSource.workspace_id == workspace_id,
                DataSource.deleted_at.is_(None),
            )
        )


class PipelineRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(
        self,
        workspace_id: UUID,
        page: int,
        page_size: int,
        search: str | None = None,
    ) -> tuple[list[Pipeline], int]:
        statement = select(Pipeline).where(
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        count_statement = (
            select(func.count())
            .select_from(Pipeline)
            .where(
                Pipeline.workspace_id == workspace_id,
                Pipeline.deleted_at.is_(None),
            )
        )
        if search:
            pattern = f"%{search}%"
            statement = statement.where(Pipeline.name.ilike(pattern))
            count_statement = count_statement.where(Pipeline.name.ilike(pattern))
        rows = (
            (
                await self.session.execute(
                    statement.order_by(Pipeline.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        total = int((await self.session.execute(count_statement)).scalar_one())
        return list(rows), total

    async def get(self, workspace_id: UUID, pipeline_id: UUID) -> Pipeline | None:
        return await self.session.scalar(
            select(Pipeline).where(
                Pipeline.id == pipeline_id,
                Pipeline.workspace_id == workspace_id,
                Pipeline.deleted_at.is_(None),
            )
        )

    async def next_version_number(self, pipeline_id: UUID) -> int:
        result = await self.session.execute(
            select(func.coalesce(func.max(PipelineVersion.version_number), 0)).where(
                PipelineVersion.pipeline_id == pipeline_id
            )
        )
        return int(result.scalar_one()) + 1

    async def get_version(
        self, workspace_id: UUID, pipeline_id: UUID, version_id: UUID
    ) -> PipelineVersion | None:
        return await self.session.scalar(
            select(PipelineVersion).where(
                PipelineVersion.id == version_id,
                PipelineVersion.pipeline_id == pipeline_id,
                PipelineVersion.workspace_id == workspace_id,
            )
        )

    async def list_versions(self, workspace_id: UUID, pipeline_id: UUID) -> list[PipelineVersion]:
        result = await self.session.execute(
            select(PipelineVersion)
            .where(
                PipelineVersion.pipeline_id == pipeline_id,
                PipelineVersion.workspace_id == workspace_id,
            )
            .order_by(PipelineVersion.version_number.desc())
        )
        return list(result.scalars())
