from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest
from platform_api.models.pipeline import (
    PipelineRun,
    PipelineRunMetric,
    PipelineSchedule,
    PipelineScheduleOccurrence,
)
from platform_api.orchestration.scheduler import (
    _active_run,
    _create_run,
    _dispatch_run,
    _due_occurrences,
    _next_after,
    _persist_reconciled_run_metrics,
    _reconcile_occurrences,
    _record_occurrence,
)
from sqlalchemy.ext.asyncio import AsyncSession


def schedule() -> PipelineSchedule:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    return PipelineSchedule(
        id=uuid4(),
        workspace_id=uuid4(),
        pipeline_id=uuid4(),
        schedule_type="cron",
        cron_expression="*/5 * * * *",
        timezone="UTC",
        enabled=True,
        start_at=now,
        end_at=None,
        next_run_at=now,
        last_run_at=None,
        misfire_policy="catch_up",
        overlap_policy="allow",
        max_catch_up=3,
        skipped_occurrences=0,
        execution_parameters={"limit": 10},
        created_at=now,
        updated_at=now,
    )


def test_due_occurrence_and_next_after_helpers() -> None:
    row = schedule()
    next_value = _next_after(row, datetime(2026, 1, 1, 0, 0, tzinfo=UTC))
    assert next_value.minute in {0, 5}
    due, overflow = _due_occurrences(
        row,
        datetime(2026, 1, 1, 0, 20, tzinfo=UTC),
    )
    assert len(due) >= 1
    assert isinstance(overflow, bool)
    row.cron_expression = None
    assert _due_occurrences(row, datetime(2026, 1, 2, tzinfo=UTC))[0] == []


@pytest.mark.asyncio
async def test_record_occurrence_active_run_and_reconcile_occurrences() -> None:
    row = schedule()
    existing_session = SimpleNamespace(
        scalar=AsyncMock(return_value=SimpleNamespace(id=uuid4())),
    )
    assert (
        await _record_occurrence(
            cast(AsyncSession, existing_session),
            row,
            datetime(2026, 1, 1, tzinfo=UTC),
            status="submitted",
        )
        is None
    )

    def add(value: object) -> None:
        if isinstance(value, PipelineScheduleOccurrence):
            value.id = uuid4()

    new_session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        add=Mock(side_effect=add),
        flush=AsyncMock(),
    )
    occurrence = await _record_occurrence(
        cast(AsyncSession, new_session),
        row,
        datetime(2026, 1, 1, 0, 5, tzinfo=UTC),
        status="queued",
        detail="queued",
    )
    assert occurrence is not None
    assert occurrence.status == "queued"

    active_run = SimpleNamespace(id=uuid4(), status="running")
    active_session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[SimpleNamespace(id=row.pipeline_id), active_run]),
    )
    assert (
        await _active_run(
            cast(AsyncSession, active_session),
            row,
        )
        is active_run
    )

    reconciled_occurrence = SimpleNamespace(status="queued")
    reconciled_run = SimpleNamespace(status="succeeded")
    execute_result = MagicMock()
    execute_result.all.return_value = [(reconciled_occurrence, reconciled_run)]
    reconcile_session = SimpleNamespace(
        execute=AsyncMock(return_value=execute_result),
    )
    await _reconcile_occurrences(
        cast(AsyncSession, reconcile_session),
        row,
    )
    assert reconciled_occurrence.status == "succeeded"


@pytest.mark.asyncio
async def test_create_scheduled_run_for_published_pipeline() -> None:
    row = schedule()
    occurrence = PipelineScheduleOccurrence(
        id=uuid4(),
        workspace_id=row.workspace_id,
        schedule_id=row.id,
        scheduled_for=datetime(2026, 1, 1, tzinfo=UTC),
        status="queued",
    )
    pipeline = SimpleNamespace(
        id=row.pipeline_id,
        workspace_id=row.workspace_id,
        status="published",
        published_version_id=uuid4(),
        deleted_at=None,
    )
    version = SimpleNamespace(
        id=uuid4(),
        published_at=datetime.now(UTC),
        definition={
            "nodes": [{"id": "start", "type": "control.start", "config": {}}],
            "edges": [],
        },
    )

    def add(value: object) -> None:
        if isinstance(value, PipelineRun):
            value.id = uuid4()

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, version]),
        add=Mock(side_effect=add),
        flush=AsyncMock(),
    )
    run = await _create_run(
        cast(AsyncSession, session),
        row,
        occurrence,
    )
    assert run is not None
    assert run.trigger_type == "scheduled"
    assert occurrence.pipeline_run_id == run.id


@pytest.mark.asyncio
async def test_create_scheduled_run_handles_paused_and_missing_published_pipeline() -> None:
    row = schedule()
    occurrence = PipelineScheduleOccurrence(
        id=uuid4(),
        workspace_id=row.workspace_id,
        schedule_id=row.id,
        scheduled_for=datetime(2026, 1, 1, tzinfo=UTC),
        status="queued",
    )
    paused = SimpleNamespace(
        id=row.pipeline_id,
        status="paused",
        published_version_id=uuid4(),
        deleted_at=None,
    )
    paused_session = SimpleNamespace(scalar=AsyncMock(return_value=paused))
    assert (
        await _create_run(
            cast(AsyncSession, paused_session),
            row,
            occurrence,
        )
        is None
    )
    assert occurrence.status == "skipped"

    missing_session = SimpleNamespace(scalar=AsyncMock(return_value=None))
    occurrence.status = "queued"
    assert (
        await _create_run(
            cast(AsyncSession, missing_session),
            row,
            occurrence,
        )
        is None
    )
    assert occurrence.status == "failed"


@pytest.mark.asyncio
async def test_persist_reconciled_metrics_creates_and_updates() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    run = SimpleNamespace(
        id=uuid4(),
        workspace_id=uuid4(),
        created_at=now,
        started_at=now,
        duration_ms=25,
        records_extracted=10,
        records_processed=8,
        records_failed=1,
    )
    attempts = [
        SimpleNamespace(attempt_number=1),
        SimpleNamespace(attempt_number=2),
    ]
    tasks = [
        SimpleNamespace(status="succeeded"),
        SimpleNamespace(status="failed"),
        SimpleNamespace(status="skipped"),
    ]
    attempts_result = MagicMock()
    attempts_result.all.return_value = attempts

    class Session:
        def __init__(self) -> None:
            self.added: list[object] = []

        async def scalars(self, _statement: object) -> MagicMock:
            return attempts_result

        async def scalar(self, _statement: object) -> PipelineRunMetric | None:
            return None

        def add(self, value: object) -> None:
            self.added.append(value)

    session = Session()
    await _persist_reconciled_run_metrics(
        cast(AsyncSession, session),
        cast(PipelineRun, run),
        tasks,
    )
    assert len(session.added) == 1

    existing = PipelineRunMetric(
        workspace_id=run.workspace_id,
        pipeline_run_id=run.id,
        queued_ms=0,
        execution_ms=0,
        task_count=0,
        succeeded_tasks=0,
        failed_tasks=0,
        skipped_tasks=0,
        retry_count=0,
        records_extracted=0,
        records_processed=0,
        records_failed=0,
    )
    updated_session = SimpleNamespace(
        scalars=AsyncMock(return_value=attempts_result),
        scalar=AsyncMock(return_value=existing),
        add=Mock(),
    )
    await _persist_reconciled_run_metrics(
        cast(AsyncSession, updated_session),
        cast(PipelineRun, run),
        tasks,
    )
    assert existing.task_count == 3
    assert existing.retry_count == 1


@pytest.mark.asyncio
async def test_dispatch_run_calls_celery_task(monkeypatch: pytest.MonkeyPatch) -> None:
    import platform_api.tasks.orchestration as orchestration

    called: dict[str, object] = {}

    def apply_async(*, args: list[str], task_id: str) -> None:
        called["args"] = args
        called["task_id"] = task_id

    monkeypatch.setattr(
        orchestration.execute_pipeline_run_task,
        "apply_async",
        apply_async,
    )
    run_id = uuid4()
    await _dispatch_run(run_id)
    assert called["args"] == [str(run_id)]
    assert called["task_id"] == str(run_id)
