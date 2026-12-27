from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints import pipeline_schedules
from platform_api.api.v1.endpoints.pipeline_schedules import ScheduleUpdate
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.core import Workspace
from platform_api.models.pipeline import PipelineSchedule
from platform_api.orchestration.scheduler import _due_occurrences
from platform_api.orchestration.scheduling import MAX_MISFIRE_SCAN, select_misfire_occurrences
from sqlalchemy.ext.asyncio import AsyncSession

NOW = datetime(2026, 12, 20, 9, 20, tzinfo=UTC)
DUE = datetime(2026, 12, 20, 9, 0, tzinfo=UTC)


class FrozenDateTime(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW.astimezone(tz) if tz is not None else NOW.replace(tzinfo=None)


def fixture_schedule(**overrides: object) -> PipelineSchedule:
    values = {
        "id": uuid4(),
        "workspace_id": uuid4(),
        "pipeline_id": uuid4(),
        "schedule_type": "cron",
        "cron_expression": "*/5 * * * *",
        "timezone": "Africa/Nairobi",
        "enabled": True,
        "start_at": None,
        "end_at": None,
        "next_run_at": DUE,
        "last_run_at": None,
        "misfire_policy": "latest",
        "overlap_policy": "skip",
        "max_catch_up": 2,
        "skipped_occurrences": 0,
        "execution_parameters": {},
    }
    return PipelineSchedule(**{**values, **overrides})


async def patch_schedule(
    monkeypatch: pytest.MonkeyPatch,
    row: PipelineSchedule,
    payload: ScheduleUpdate,
    *,
    pending: list[object] | None = None,
) -> None:
    monkeypatch.setattr(pipeline_schedules, "datetime", FrozenDateTime)
    pipeline = SimpleNamespace(
        id=row.pipeline_id,
        workspace_id=row.workspace_id,
        status="published",
        published_version_id=uuid4(),
    )
    version = SimpleNamespace(
        published_at=NOW,
        definition={"nodes": [{"id": "start", "type": "control.start", "config": {}}], "edges": []},
    )
    result = MagicMock()
    result.all.return_value = pending or []
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, row, version]),
        scalars=AsyncMock(return_value=result),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    context = WorkspaceContext(
        principal=Principal("test", "user", "test", "test", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=row.workspace_id)),
        membership=None,
        role=None,
        permissions=frozenset({"pipelines.update"}),
        correlation_id="schedule-fixture",
    )
    request = Request({"type": "http", "method": "PATCH", "path": "/", "headers": []})
    await pipeline_schedules.update_schedule(
        row.workspace_id,
        row.pipeline_id,
        row.id,
        payload,
        request,
        context,
        cast(AsyncSession, session),
    )
    session.commit.assert_awaited_once()


@pytest.mark.parametrize(
    "payload",
    [
        ScheduleUpdate(execution_parameters={"limit": 100}),
        ScheduleUpdate(misfire_policy="catch_up"),
        ScheduleUpdate(
            cron_expression="*/5 * * * *",
            timezone="Africa/Nairobi",
            enabled=True,
            start_at=None,
            end_at=None,
            execution_parameters={"limit": 100},
        ),
    ],
)
async def test_non_timing_edits_preserve_overdue_occurrences(
    monkeypatch: pytest.MonkeyPatch, payload: ScheduleUpdate
) -> None:
    row = fixture_schedule()
    await patch_schedule(monkeypatch, row, payload)
    assert row.next_run_at == DUE
    due, overflow = _due_occurrences(row, NOW)
    assert not overflow
    assert due == [DUE + timedelta(minutes=5 * index) for index in range(5)]
    dispatch, skipped = select_misfire_occurrences(due, row.misfire_policy, row.max_catch_up)
    assert dispatch[-1] == NOW
    assert len(dispatch) == (2 if row.misfire_policy == "catch_up" else 1)
    assert len(dispatch) + len(skipped) == 5


async def test_real_timing_edit_reanchors_to_future(monkeypatch: pytest.MonkeyPatch) -> None:
    row = fixture_schedule()
    await patch_schedule(monkeypatch, row, ScheduleUpdate(cron_expression="0 * * * *"))
    assert row.next_run_at == NOW.replace(hour=10, minute=0)
    assert _due_occurrences(row, NOW) == ([], False)


async def test_disable_and_reenable_does_not_backfill_intentional_pause(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    row = fixture_schedule()
    pending = SimpleNamespace(status="queued", detail=None)
    await patch_schedule(monkeypatch, row, ScheduleUpdate(enabled=False), pending=[pending])
    assert row.next_run_at is None and not row.enabled
    assert pending.status == "skipped"
    assert row.skipped_occurrences == 1
    await patch_schedule(monkeypatch, row, ScheduleUpdate(enabled=True))
    assert row.next_run_at == NOW + timedelta(minutes=5)
    assert _due_occurrences(row, NOW) == ([], False)


@pytest.mark.parametrize("policy", ["skip", "latest", "catch_up"])
def test_missed_schedule_never_dispatches_after_end_window(policy: str) -> None:
    end = DUE + timedelta(minutes=10)
    row = fixture_schedule(end_at=end, misfire_policy=policy)
    due, overflow = _due_occurrences(row, NOW)
    assert not overflow
    assert due == [DUE, DUE + timedelta(minutes=5), end]
    dispatch, skipped = select_misfire_occurrences(due, policy, 2)
    assert all(instant <= end for instant in dispatch + skipped)


@pytest.mark.parametrize("policy", ["skip", "latest", "catch_up"])
def test_overflow_coalescing_respects_end_window(policy: str) -> None:
    end = DUE + timedelta(minutes=5 * (MAX_MISFIRE_SCAN + 4))
    row = fixture_schedule(end_at=end, misfire_policy=policy)
    due, overflow = _due_occurrences(row, end + timedelta(days=1))
    assert overflow
    assert all(instant <= end for instant in due)
    if policy != "skip":
        assert due[-1] == end


def test_cursor_already_beyond_end_has_no_occurrence() -> None:
    row = fixture_schedule(end_at=DUE - timedelta(minutes=1))
    assert _due_occurrences(row, NOW) == ([], False)


@pytest.mark.parametrize("policy", ["skip", "latest"])
async def test_scheduler_counts_only_new_skips_including_overlap(
    monkeypatch: pytest.MonkeyPatch, policy: str
) -> None:
    from platform_api.orchestration import scheduler

    row = fixture_schedule(misfire_policy=policy, overlap_policy="skip")
    candidates = MagicMock()
    candidates.all.return_value = [(row.id, row.pipeline_id)]
    waiting = MagicMock()
    waiting.all.return_value = []
    pipelines = MagicMock()
    pipelines.all.return_value = [row.pipeline_id]
    schedules = MagicMock()
    schedules.all.return_value = [row]
    session = MagicMock()
    session.__aenter__ = AsyncMock(return_value=session)
    session.__aexit__ = AsyncMock(return_value=False)
    session.execute = AsyncMock(side_effect=[candidates, waiting])
    session.scalars = AsyncMock(side_effect=[pipelines, schedules])
    session.scalar = AsyncMock(return_value=None)
    session.commit = AsyncMock()
    monkeypatch.setattr(scheduler, "SessionFactory", lambda: session)
    monkeypatch.setattr(scheduler, "_recover_stale_runs", AsyncMock())
    monkeypatch.setattr(scheduler, "_reconcile_occurrences", AsyncMock())
    monkeypatch.setattr(
        scheduler, "_active_run", AsyncMock(return_value=SimpleNamespace(id=uuid4()))
    )
    monkeypatch.setattr(
        scheduler,
        "_record_occurrence",
        AsyncMock(
            side_effect=[None] + [SimpleNamespace(status="queued", detail=None) for _ in range(4)]
        ),
    )
    dispatch = AsyncMock()
    monkeypatch.setattr(scheduler, "_dispatch_run", dispatch)
    outcome = await scheduler.process_due_schedules(NOW)
    # Four new skips, and one already-recorded occurrence must not inflate counts.
    assert row.skipped_occurrences == 4
    assert outcome == {"dispatched": 0, "skipped": 4, "failed": 0}
    assert row.next_run_at == NOW + timedelta(minutes=5)
    dispatch.assert_not_awaited()
