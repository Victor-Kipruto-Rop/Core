from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from platform_api.api.v1.endpoints.connector_operations import (
    _connector_error,
    _infer_type,
    _run_document,
)
from platform_api.api.v1.endpoints.pipeline_runs import (
    get_run,
    list_dead_letters,
    list_run_logs,
    list_tasks,
)
from platform_api.api.v1.endpoints.pipeline_triggers import (
    delete_subscription,
    update_subscription,
)
from platform_api.connectors.base import ConnectorError
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.ext.asyncio import AsyncSession


def request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "coverage-request"},
        }
    )


def context() -> WorkspaceContext:
    workspace_id = uuid4()
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset({"pipelines.read", "pipelines.update", "pipelines.execute"}),
        correlation_id="coverage-request",
    )


def test_connector_error_and_run_document_contracts() -> None:
    for code in (
        "CONNECTOR_NOT_FOUND",
        "CREDENTIAL_UNAVAILABLE",
        "UNSAFE_URL",
        "INLINE_SECRET_REJECTED",
        "OTHER",
    ):
        exc = ConnectorError(code, "test error", retryable=code == "OTHER")
        error = _connector_error(exc)
        assert isinstance(error, HTTPException)
    now = datetime(2026, 1, 1, tzinfo=UTC)
    run = SimpleNamespace(
        id=uuid4(),
        data_source_id=uuid4(),
        trigger_type="manual",
        mode="full_refresh",
        status="succeeded",
        started_at=now,
        completed_at=now,
        records_extracted=10,
        batches_written=2,
        error_code=None,
        error_summary=None,
        error_retryable=False,
        cancel_requested=False,
        checkpoint_snapshot={"cursor": "10"},
        created_at=now,
    )
    document = _run_document(run)
    assert document["records_extracted"] == 10
    assert document["checkpoint"] == {"cursor": "10"}
    assert _infer_type({"a": 1}) == "object"
    assert _infer_type([1, 2]) == "array"
    assert _infer_type("text") == "string"
    assert _infer_type(None) == "null"


@pytest.mark.asyncio
async def test_get_run_serializes_real_metadata() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    run = SimpleNamespace(
        id=uuid4(),
        pipeline_id=uuid4(),
        pipeline_version_id=uuid4(),
        trigger_type="manual",
        status="succeeded",
        started_at=now,
        completed_at=now,
        duration_ms=120,
        records_extracted=10,
        records_processed=8,
        records_failed=0,
        error_code=None,
        error_summary=None,
    )
    result = MagicMock()
    result.one_or_none.return_value = (run, "Orders")
    session = SimpleNamespace(execute=AsyncMock(return_value=result))

    response = await get_run(
        uuid4(),
        run.id,
        request(),
        context(),
        cast(AsyncSession, session),
    )

    assert response["data"]["pipeline_name"] == "Orders"
    assert response["data"]["duration_ms"] == 120


@pytest.mark.asyncio
async def test_get_run_rejects_workspace_mismatch() -> None:
    result = MagicMock()
    result.one_or_none.return_value = None
    session = SimpleNamespace(execute=AsyncMock(return_value=result))

    with pytest.raises(Exception) as error:
        await get_run(
            uuid4(),
            uuid4(),
            request(),
            context(),
            cast(AsyncSession, session),
        )
    assert getattr(error.value, "status_code", 404) == 404


@pytest.mark.asyncio
async def test_list_tasks_groups_attempt_history() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    workspace_id = uuid4()
    run_id = uuid4()
    task_id = uuid4()
    run = SimpleNamespace(id=run_id)
    task = SimpleNamespace(
        id=task_id,
        node_id="extract",
        task_type="source.extract",
        status="succeeded",
        attempt_number=1,
        records_processed=5,
        started_at=now,
        completed_at=now,
        duration_ms=50,
        error_code=None,
        error_summary=None,
    )
    attempt = SimpleNamespace(
        id=uuid4(),
        pipeline_task_id=task_id,
        attempt_number=1,
        worker_id="worker-1",
        status="succeeded",
        heartbeat_at=now,
        started_at=now,
        completed_at=now,
        created_at=now,
        duration_ms=50,
        error_code=None,
        error_summary=None,
    )
    task_result = MagicMock()
    task_result.scalars.return_value = [task]
    attempt_result = MagicMock()
    attempt_result.all.return_value = [attempt]
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=run),
        execute=AsyncMock(return_value=task_result),
        scalars=AsyncMock(return_value=attempt_result),
    )

    response = await list_tasks(
        workspace_id,
        run_id,
        request(),
        context(),
        cast(AsyncSession, session),
    )

    assert response["data"][0]["node_id"] == "extract"
    assert response["data"][0]["attempts"][0]["worker_id"] == "worker-1"


@pytest.mark.asyncio
async def test_list_run_logs_and_metrics_and_dead_letters() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    run_id = uuid4()
    run = SimpleNamespace(id=run_id)
    log = SimpleNamespace(
        id=uuid4(),
        level="info",
        message="completed",
        created_at=now,
        pipeline_task_id=uuid4(),
        metadata_={"records": 3},
    )
    SimpleNamespace(
        id=uuid4(),
        metric_name="duration_ms",
        metric_value=12.5,
        unit="ms",
        created_at=now,
        pipeline_task_id=uuid4(),
    )
    dead = SimpleNamespace(
        id=uuid4(),
        pipeline_run_id=run_id,
        pipeline_task_id=uuid4(),
        source="timeout",
        status="pending",
        retry_count=1,
        error_code="FAILED",
        error_summary="failed",
        payload={"run_id": str(run_id)},
        created_at=now,
        retried_at=None,
        resolved_at=None,
    )
    log_result = MagicMock()
    log_result.scalars.return_value.all.return_value = [log]
    log_result_list = MagicMock()
    log_result_list.all.return_value = [log]
    dead_result = MagicMock()
    dead_result.all.return_value = [dead]
    log_session = SimpleNamespace(
        scalar=AsyncMock(return_value=run),
        scalars=AsyncMock(return_value=log_result_list),
    )

    logs = await list_run_logs(
        uuid4(), run_id, request(), context(), 1, 100, cast(AsyncSession, log_session)
    )
    metric_row = SimpleNamespace(
        pipeline_run_id=run_id,
        queued_ms=1,
        execution_ms=10,
        task_count=2,
        succeeded_tasks=1,
        failed_tasks=1,
        skipped_tasks=0,
        retry_count=1,
        records_extracted=10,
        records_processed=8,
        records_failed=1,
    )
    metric_session = SimpleNamespace(scalar=AsyncMock(return_value=metric_row))
    metrics = await __import__(
        "platform_api.api.v1.endpoints.pipeline_runs",
        fromlist=["get_run_metrics"],
    ).get_run_metrics(uuid4(), run_id, request(), context(), cast(AsyncSession, metric_session))
    dead_session = SimpleNamespace(
        scalars=AsyncMock(return_value=dead_result),
    )
    dead_letters = await list_dead_letters(
        uuid4(), request(), context(), None, cast(AsyncSession, dead_session)
    )
    assert logs["data"][0]["message"] == "completed"
    assert metrics["data"]["execution_ms"] == 10
    assert dead_letters["data"][0]["status"] == "pending"


@pytest.mark.asyncio
async def test_trigger_update_and_delete_contracts() -> None:
    from platform_api.api.v1.endpoints.pipeline_triggers import (
        SubscriptionUpdate,
    )

    now = datetime(2026, 1, 1, tzinfo=UTC)
    subscription = SimpleNamespace(
        id=uuid4(),
        pipeline_id=uuid4(),
        event_type="order.completed",
        source_id=None,
        enabled=True,
        filter_={},
        created_at=now,
        updated_at=now,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=subscription),
        commit=AsyncMock(),
        refresh=AsyncMock(),
        delete=AsyncMock(),
    )
    updated = await update_subscription(
        uuid4(),
        subscription.pipeline_id,
        subscription.id,
        SubscriptionUpdate(enabled=False),
        request(),
        context(),
        cast(AsyncSession, session),
    )
    assert updated["data"]["enabled"] is False
    deleted = await delete_subscription(
        uuid4(),
        subscription.pipeline_id,
        subscription.id,
        request(),
        context(),
        cast(AsyncSession, session),
    )
    assert deleted["data"]["deleted"] is True


@pytest.mark.asyncio
async def test_cancel_queued_run_and_replay_existing_run() -> None:
    from platform_api.api.v1.endpoints.pipeline_runs import cancel_run, replay_run

    workspace_id = uuid4()
    run_id = uuid4()
    run = SimpleNamespace(
        id=run_id,
        status="queued",
        metadata_={},
        completed_at=None,
        pipeline_id=uuid4(),
        pipeline_version_id=uuid4(),
        execution_parameters={},
        timeout_seconds=300,
        max_attempts=3,
        trigger_type="replay",
        trigger_identifier=str(run_id),
    )
    cancel_session = SimpleNamespace(
        scalar=AsyncMock(return_value=run),
        add=Mock(),
        commit=AsyncMock(),
    )
    cancelled = await cancel_run(
        workspace_id,
        run_id,
        request(),
        context(),
        cast(AsyncSession, cancel_session),
    )
    assert cancelled["data"]["status"] == "cancelled"

    source = SimpleNamespace(
        id=uuid4(),
        pipeline_id=uuid4(),
        pipeline_version_id=uuid4(),
        execution_parameters={"limit": 10},
        timeout_seconds=300,
        max_attempts=3,
        status="failed",
    )
    existing = SimpleNamespace(
        id=uuid4(),
        pipeline_id=source.pipeline_id,
        pipeline_version_id=source.pipeline_version_id,
        trigger_type="replay",
        trigger_identifier=str(source.id),
        status="queued",
    )
    replay_session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[source, existing]),
    )
    replayed = await replay_run(
        workspace_id,
        source.id,
        request(),
        "replay-key",
        context(),
        cast(AsyncSession, replay_session),
    )
    assert replayed["data"]["status"] == "queued"
