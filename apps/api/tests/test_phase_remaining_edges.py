from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from platform_api.api.v1.endpoints import pipeline_runs, pipeline_schedules
from platform_api.api.v1.endpoints.storage import (
    list_storage_objects,
    storage_overview,
)
from platform_api.core.auth import Principal
from platform_api.core.exceptions import ConflictError, ResourceNotFound
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.ext.asyncio import AsyncSession


def workspace_context(permission_keys: frozenset[str]) -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=uuid4(), status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=permission_keys,
        correlation_id="test-request",
    )


@pytest.mark.asyncio
async def test_storage_overview_aggregates_usage_reservations_and_objects() -> None:
    ctx = workspace_context(frozenset({"storage.connections.read"}))
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[1000, 100, 3, 2]),
    )
    response = await storage_overview(
        ctx,
        cast(AsyncSession, session),
    )
    data = response["data"]
    assert data["used_bytes"] == 1000
    assert data["reserved_bytes"] == 100
    assert data["available_bytes"] >= 0
    assert data["object_count"] == 3
    assert data["connection_count"] == 2


@pytest.mark.asyncio
async def test_storage_object_listing_paginates_workspace_rows() -> None:
    ctx = workspace_context(frozenset({"storage.connections.read"}))
    rows = [
        SimpleNamespace(
            id=uuid4(),
            connection_id=uuid4(),
            object_key=f"workspaces/{ctx.workspace.id}/documents/file.txt",
            storage_layer="documents",
            content_type="text/plain",
            byte_size=12,
            checksum_sha256="a" * 64,
            status="committed",
            created_at=datetime.now(UTC),
        )
    ]
    execute_result = SimpleNamespace(scalars=lambda: iter(rows))
    session = SimpleNamespace(
        execute=AsyncMock(return_value=execute_result),
        scalar=AsyncMock(return_value=1),
    )
    response = await list_storage_objects(
        ctx,
        1,
        25,
        cast(AsyncSession, session),
    )
    assert len(response["data"]) == 1
    assert response["pagination"]["total_items"] == 1


@pytest.mark.asyncio
async def test_pipeline_run_list_returns_paginated_records() -> None:
    workspace_id = uuid4()
    row = SimpleNamespace(
        id=uuid4(),
        pipeline_id=uuid4(),
        pipeline_version_id=uuid4(),
        trigger_type="manual",
        status="succeeded",
        started_at=datetime.now(UTC),
        completed_at=datetime.now(UTC),
        duration_ms=100,
        created_at=datetime.now(UTC),
    )
    execute_result = SimpleNamespace(all=lambda: [(row, "Orders")])
    session = SimpleNamespace(
        execute=AsyncMock(side_effect=[execute_result, SimpleNamespace(scalar_one=lambda: 1)]),
    )
    response = await pipeline_runs.list_runs(
        workspace_id,
        SimpleNamespace(state=SimpleNamespace(correlation_id="test")),
        cast(object, SimpleNamespace()),
        1,
        25,
        None,
        cast(AsyncSession, session),
    )
    assert response["data"][0]["pipeline_name"] == "Orders"


@pytest.mark.asyncio
async def test_pipeline_run_get_rejects_cross_workspace_run() -> None:
    session = SimpleNamespace(
        execute=AsyncMock(return_value=SimpleNamespace(one_or_none=lambda: None))
    )
    with pytest.raises(ResourceNotFound):
        await pipeline_runs.get_run(
            uuid4(),
            uuid4(),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test")),
            cast(object, SimpleNamespace()),
            cast(AsyncSession, session),
        )


@pytest.mark.asyncio
async def test_cancel_run_rejects_terminal_run() -> None:
    run = SimpleNamespace(
        id=uuid4(),
        status="succeeded",
        metadata_={},
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=run),
    )
    ctx = workspace_context(frozenset({"pipelines.execute"}))
    with pytest.raises(ConflictError):
        await pipeline_runs.cancel_run(
            ctx.workspace.id,
            run.id,
            SimpleNamespace(state=SimpleNamespace(correlation_id="test")),
            ctx,
            cast(AsyncSession, session),
        )


@pytest.mark.asyncio
async def test_schedule_payload_validation_rejects_secret_and_timezone() -> None:
    from platform_api.api.v1.endpoints.pipeline_schedules import ScheduleCreate

    with pytest.raises(ValueError):
        ScheduleCreate(
            cron_expression="*/5 * * * *",
            execution_parameters={"password": "secret"},
        )
    with pytest.raises(ValueError):
        ScheduleCreate(
            cron_expression="*/5 * * * *",
            start_at=datetime(2026, 1, 1),
        )


@pytest.mark.asyncio
async def test_schedule_list_rejects_missing_pipeline() -> None:
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
    )
    ctx = workspace_context(frozenset({"pipelines.read"}))
    with pytest.raises(ResourceNotFound):
        await pipeline_schedules.list_schedules(
            ctx.workspace.id,
            uuid4(),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test")),
            cast(object, SimpleNamespace()),
            cast(AsyncSession, session),
        )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload_enabled", "cron"),
    [
        (True, "*/5 * * * *"),
        (False, "*/10 * * * *"),
    ],
)
async def test_schedule_create_payload_contract(
    payload_enabled: bool,
    cron: str,
) -> None:
    from platform_api.api.v1.endpoints.pipeline_schedules import ScheduleCreate

    payload = ScheduleCreate(
        cron_expression=cron,
        timezone="UTC",
        enabled=payload_enabled,
    )
    assert payload.enabled is payload_enabled
    assert payload.cron_expression == cron
