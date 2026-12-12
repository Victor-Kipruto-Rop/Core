from dataclasses import replace
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.pipelines import (
    PipelineDraftWrite,
    PipelineTemplateInstantiate,
    PipelineUpdate,
    PipelineVersionCreate,
    create_pipeline,
    create_pipeline_from_template,
    create_version,
    list_pipeline_templates,
    list_task_types,
    publish_pipeline,
    save_pipeline_draft,
    update_pipeline,
)
from platform_api.core.auth import Principal
from platform_api.core.exceptions import ConflictError
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.connector import DataSource
from platform_api.models.core import Workspace, WorkspaceMembership
from platform_api.models.pipeline import Pipeline, PipelineDraft, PipelineVersion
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
                "data_sources.read",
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
    saved_draft = object()
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, saved_draft]),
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
        delete=AsyncMock(),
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
        session.delete.assert_awaited_once_with(saved_draft)
    finally:
        endpoints.PipelineRepository.next_version_number = original_next


@pytest.mark.asyncio
async def test_pipeline_with_unsaved_draft_cannot_be_published() -> None:
    ctx = context()
    pipeline = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        status="draft",
        current_version_id=uuid4(),
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, SimpleNamespace(revision=1)]),
    )
    with pytest.raises(ConflictError, match="Save the current draft as a version"):
        await publish_pipeline(
            ctx.workspace.id,
            pipeline.id,
            SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
            ctx,
            cast(AsyncSession, session),
        )


@pytest.mark.asyncio
async def test_pipeline_draft_autosave_increments_revision_and_rejects_stale_writes() -> None:
    ctx = context()
    pipeline = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        status="draft",
    )
    saved_at = datetime.now(UTC)

    def add(row: object) -> None:
        if isinstance(row, PipelineDraft):
            row.updated_at = saved_at

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, None]),
        add=Mock(side_effect=add),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    response = await save_pipeline_draft(
        ctx.workspace.id,
        pipeline.id,
        PipelineDraftWrite(
            definition={"schema_version": 1, "nodes": [], "edges": []},
            expected_revision=0,
        ),
        SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["revision"] == 1
    session.refresh.assert_awaited_once()

    existing_draft = SimpleNamespace(revision=1)
    stale_session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, existing_draft]),
        add=Mock(),
        commit=AsyncMock(),
    )
    with pytest.raises(ConflictError):
        await save_pipeline_draft(
            ctx.workspace.id,
            pipeline.id,
            PipelineDraftWrite(
                definition={"schema_version": 1, "nodes": [], "edges": []},
                expected_revision=0,
            ),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
            ctx,
            cast(AsyncSession, stale_session),
        )
    stale_session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_node_catalog_exposes_only_executable_tasks_with_configuration_metadata() -> None:
    ctx = context()
    response = await list_task_types(
        ctx.workspace.id,
        SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
        ctx,
    )

    nodes = response["data"]
    assert isinstance(nodes, list)
    tasks = {item["key"]: item for item in nodes}
    assert "source.extract" in tasks
    assert tasks["source.extract"]["required_config"] == ["source_id"]
    assert tasks["source.extract"]["category"] == "source"
    assert "transform.aggregate" not in tasks
    assert "rag.query" not in tasks


@pytest.mark.asyncio
async def test_pipeline_template_catalog_lists_only_executable_templates() -> None:
    ctx = context()
    response = await list_pipeline_templates(
        ctx.workspace.id,
        SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
        ctx,
    )

    templates = response["data"]
    assert isinstance(templates, list)
    assert {item["key"] for item in templates} == {
        "source-health-check",
        "ingest-and-verify",
        "ingest-and-inspect",
    }


@pytest.mark.asyncio
async def test_create_pipeline_from_template_persists_an_executable_version() -> None:
    ctx = context()
    source_id = uuid4()
    source = cast(DataSource, SimpleNamespace(id=source_id))
    now = datetime.now(UTC)

    def add(row: object) -> None:
        if isinstance(row, Pipeline):
            row.id = uuid4()
            row.created_at = now
            row.updated_at = now
        elif isinstance(row, PipelineVersion):
            row.id = uuid4()
            row.created_at = now
            row.published_at = None

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[source, None, source]),
        add=Mock(side_effect=add),
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    response = await create_pipeline_from_template(
        ctx.workspace.id,
        "ingest-and-verify",
        PipelineTemplateInstantiate(name="Orders ingestion", source_id=source_id),
        SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
        ctx,
        cast(AsyncSession, session),
    )

    created = response["data"]
    assert created["pipeline"]["name"] == "Orders ingestion"
    assert created["template_key"] == "ingest-and-verify"
    assert created["version"]["definition"]["nodes"][0]["config"] == {"source_id": str(source_id)}
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_create_pipeline_from_template_requires_source_read_permission() -> None:
    ctx = replace(
        context(),
        permissions=frozenset({"pipelines.create"}),
    )

    with pytest.raises(HTTPException) as error:
        await create_pipeline_from_template(
            ctx.workspace.id,
            "ingest-and-verify",
            PipelineTemplateInstantiate(name="Orders ingestion", source_id=uuid4()),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test-request")),
            ctx,
            cast(AsyncSession, SimpleNamespace()),
        )

    assert error.value.status_code == 403


def test_pipeline_versions_reject_inline_credentials_and_oversized_graphs() -> None:
    with pytest.raises(ValueError, match="reference stored credentials"):
        PipelineVersionCreate(
            definition={
                "nodes": [
                    {
                        "id": "extract",
                        "type": "source.extract",
                        "config": {"source_id": "source-1", "api_token": "do-not-store"},
                    }
                ],
                "edges": [],
            }
        )

    with pytest.raises(ValueError, match="256 KiB"):
        PipelineVersionCreate(
            definition={"nodes": [{"id": "x", "config": {"description": "x" * 262_145}}]}
        )
