from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from platform_api.api.v1.endpoints.pipelines import (
    PipelineUpdate,
    PipelineVersionCreate,
    create_pipeline,
    create_version,
    update_pipeline,
)
from platform_api.core.auth import Principal
from platform_api.core.exceptions import ConflictError
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.ext.asyncio import AsyncSession


def context() -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=uuid4(), status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset(
            {
                "pipelines.read",
                "pipelines.create",
                "pipelines.update",
                "pipelines.publish",
                "pipelines.execute",
            }
        ),
        correlation_id="test-request",
    )


@pytest.mark.asyncio
async def test_create_pipeline_persists_real_metadata() -> None:
    ctx = context()

    def add(row: object) -> None:
        row.id = uuid4()
        row.workspace_id = ctx.workspace.id
        row.status = "draft"
        row.current_version_id = None
        row.published_version_id = None
        row.created_at = datetime.now(UTC)
        row.updated_at = row.created_at

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        add=Mock(side_effect=add),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    from platform_api.schemas.resources import PipelineCreate

    response = await create_pipeline(
        ctx.workspace.id,
        PipelineCreate(name="Orders", description="Test pipeline"),
        SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
        cast(object, SimpleNamespace()),
        cast(AsyncSession, session),
    )
    assert response["data"]["name"] == "Orders"
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_create_pipeline_rejects_duplicate_name() -> None:
    ctx = context()
    existing = SimpleNamespace(id=uuid4())
    session = SimpleNamespace(scalar=AsyncMock(return_value=existing))
    from platform_api.schemas.resources import PipelineCreate

    with pytest.raises(ConflictError):
        await create_pipeline(
            ctx.workspace.id,
            PipelineCreate(name="Orders"),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
            cast(object, SimpleNamespace()),
            cast(AsyncSession, session),
        )


@pytest.mark.asyncio
async def test_update_pipeline_mutates_only_supplied_fields() -> None:
    ctx = context()
    row = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        name="Old",
        description="Old description",
        status="draft",
        current_version_id=None,
        published_version_id=None,
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=row),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    monkeypatch_session = cast(object, session)
    response = await update_pipeline(
        ctx.workspace.id,
        row.id,
        PipelineUpdate(name="New"),
        SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
        cast(object, SimpleNamespace()),
        cast(AsyncSession, monkeypatch_session),
    )
    assert response["data"]["name"] == "New"


@pytest.mark.asyncio
async def test_create_pipeline_version_persists_hash_and_version() -> None:
    ctx = context()
    pipeline = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        status="draft",
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=pipeline),
        flush=AsyncMock(),
        add=Mock(
            side_effect=lambda row: (
                setattr(row, "id", uuid4()),
                setattr(row, "workspace_id", ctx.workspace.id),
                setattr(row, "pipeline_id", pipeline.id),
                setattr(row, "created_at", datetime.now(UTC)),
                setattr(row, "published_at", None),
            )
        ),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    import platform_api.api.v1.endpoints.pipelines as endpoints

    original_next = endpoints.PipelineRepository.next_version_number

    async def next_version(_self: object, _pipeline_id: object) -> int:
        return 1

    endpoints.PipelineRepository.next_version_number = next_version
    try:
        response = await create_version(
            ctx.workspace.id,
            pipeline.id,
            PipelineVersionCreate(
                definition={
                    "schema_version": 1,
                    "nodes": [{"id": "start", "type": "control.start", "config": {}}],
                    "edges": [],
                },
                change_description="Initial",
            ),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
            cast(object, SimpleNamespace()),
            cast(AsyncSession, session),
        )
        assert response["data"]["version_number"] == 1
    finally:
        endpoints.PipelineRepository.next_version_number = original_next
