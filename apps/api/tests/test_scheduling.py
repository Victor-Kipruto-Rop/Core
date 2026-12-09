from datetime import UTC, datetime

import pytest
from platform_api.api.v1.endpoints.pipeline_schedules import ScheduleBackfill, ScheduleCreate
from platform_api.models.pipeline import (
    PipelineRun,
    PipelineSchedule,
    PipelineTask,
    PipelineTaskAttempt,
)
from platform_api.orchestration.scheduler import (
    _due_occurrences,
    _reconcile_active_tasks,
    reconciled_core_run_status,
)
from platform_api.orchestration.scheduling import (
    MAX_MISFIRE_SCAN,
    next_occurrence,
    previous_occurrence,
    select_misfire_occurrences,
    validate_schedule,
)


def test_schedule_rejects_intervals_shorter_than_five_minutes() -> None:
    with pytest.raises(ValueError, match="shorter"):
        validate_schedule("* * * * *", "Africa/Nairobi")

    validate_schedule("*/5 * * * *", "Africa/Nairobi")


def test_schedule_requires_an_iana_timezone() -> None:
    with pytest.raises(ValueError, match="IANA"):
        validate_schedule("0 9 * * 1-5", "Not/A_Timezone")


def test_nonexistent_dst_local_time_is_skipped() -> None:
    after = datetime(2026, 3, 8, 6, 45, tzinfo=UTC)

    result = next_occurrence("30 2 * * *", "America/New_York", after)

    assert result == datetime(2026, 3, 9, 6, 30, tzinfo=UTC)


def test_ambiguous_dst_time_runs_once_at_first_fold() -> None:
    before_first_fold = datetime(2026, 11, 1, 4, 45, tzinfo=UTC)
    after_first_fold = datetime(2026, 11, 1, 5, 45, tzinfo=UTC)

    assert next_occurrence("30 1 * * *", "America/New_York", before_first_fold) == datetime(
        2026, 11, 1, 5, 30, tzinfo=UTC
    )
    assert next_occurrence("30 1 * * *", "America/New_York", after_first_fold) == datetime(
        2026, 11, 2, 6, 30, tzinfo=UTC
    )
    assert previous_occurrence(
        "30 1 * * *", "America/New_York", datetime(2026, 11, 1, 6, 0, tzinfo=UTC)
    ) == datetime(2026, 11, 1, 5, 30, tzinfo=UTC)


@pytest.mark.parametrize(
    ("policy", "max_catch_up", "dispatched_indexes"),
    [
        ("skip", 3, []),
        ("latest", 3, [3]),
        ("catch_up", 2, [2, 3]),
    ],
)
def test_misfire_policy_selects_bounded_due_occurrences(
    policy: str, max_catch_up: int, dispatched_indexes: list[int]
) -> None:
    due = [datetime(2026, 1, 1, hour, tzinfo=UTC) for hour in range(4)]

    dispatched, skipped = select_misfire_occurrences(due, policy, max_catch_up)

    assert dispatched == [due[index] for index in dispatched_indexes]
    assert skipped == [item for index, item in enumerate(due) if index not in dispatched_indexes]


def test_schedule_payload_rejects_credentials() -> None:
    with pytest.raises(ValueError, match="must not contain credentials"):
        ScheduleCreate(
            cron_expression="*/5 * * * *",
            execution_parameters={"api_token": "must-not-be-persisted"},
        )


def test_schedule_payload_requires_timezone_aware_dates() -> None:
    with pytest.raises(ValueError, match="must include a timezone"):
        ScheduleCreate(
            cron_expression="*/5 * * * *",
            start_at=datetime(2026, 1, 1),
        )


def test_backfill_parameters_reject_credentials() -> None:
    with pytest.raises(ValueError, match="must not contain credentials"):
        ScheduleBackfill(
            start_at=datetime(2026, 1, 1, tzinfo=UTC),
            end_at=datetime(2026, 1, 2, tzinfo=UTC),
            execution_parameters={"nested": {"access_token": "must-not-be-persisted"}},
        )


@pytest.mark.asyncio
async def test_stale_reconciliation_finalizes_active_tasks_and_attempts() -> None:
    from types import SimpleNamespace
    from typing import cast
    from uuid import uuid4

    from sqlalchemy.ext.asyncio import AsyncSession

    class Rows:
        def __init__(self, values: list[object]) -> None:
            self.values = values

        def all(self) -> list[object]:
            return self.values

    class Session:
        def __init__(self, attempts: list[PipelineTaskAttempt]) -> None:
            self.attempts = attempts
            self.added: list[object] = []

        async def scalars(self, _statement: object) -> Rows:
            return Rows(cast(list[object], self.attempts))

        def add(self, value: object) -> None:
            self.added.append(value)

    now = datetime(2026, 1, 1, tzinfo=UTC)
    workspace_id = uuid4()
    task = PipelineTask(
        id=uuid4(),
        workspace_id=workspace_id,
        pipeline_run_id=uuid4(),
        node_id="extract",
        task_type="source.extract",
        status="running",
        started_at=now,
    )
    attempt = PipelineTaskAttempt(
        id=uuid4(),
        workspace_id=workspace_id,
        pipeline_task_id=task.id,
        attempt_number=1,
        status="running",
        started_at=now,
    )
    session = Session([attempt])
    run = SimpleNamespace(id=task.pipeline_run_id, workspace_id=workspace_id)

    await _reconcile_active_tasks(
        cast(AsyncSession, session),
        cast(PipelineRun, run),
        [task],
        "failed",
        now,
        "DAGSTER_RUN_FAILED",
        "Dagster failed.",
    )

    assert task.status == "failed"
    assert task.error_code == "DAGSTER_RUN_FAILED"
    assert attempt.status == "failed"
    assert attempt.completed_at == now
    assert len(session.added) == 1


@pytest.mark.parametrize(
    ("policy", "expected_due_count"),
    [("skip", MAX_MISFIRE_SCAN), ("latest", 2), ("catch_up", 4)],
)
def test_overflow_misfires_remain_bounded(policy: str, expected_due_count: int) -> None:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    schedule = PipelineSchedule(
        next_run_at=start,
        cron_expression="*/5 * * * *",
        timezone="UTC",
        misfire_policy=policy,
        max_catch_up=3,
    )
    now = datetime(2027, 1, 1, tzinfo=UTC)

    occurrences, overflow = _due_occurrences(schedule, now)

    assert overflow
    assert len(occurrences) == expected_due_count


@pytest.mark.parametrize(
    ("dagster_status", "task_statuses", "expected"),
    [
        ("SUCCESS", ["succeeded", "skipped"], ("succeeded", None, None)),
        (
            "SUCCESS",
            ["running"],
            (
                "failed",
                "DAGSTER_CORE_STATE_MISMATCH",
                "Dagster succeeded, but Core task state is incomplete or inconsistent.",
            ),
        ),
        (
            "SUCCESS",
            [],
            (
                "failed",
                "DAGSTER_CORE_STATE_MISMATCH",
                "Dagster succeeded, but Core task state is incomplete or inconsistent.",
            ),
        ),
        (
            "FAILURE",
            [],
            (
                "failed",
                "DAGSTER_RUN_FAILED",
                "Dagster confirmed that pipeline execution failed.",
            ),
        ),
        (
            "CANCELED",
            [],
            ("cancelled", "CANCELLED", "Dagster confirmed that the run was cancelled."),
        ),
        ("STARTED", [], (None, None, None)),
    ],
)
def test_stale_run_reconciliation_requires_dagster_and_core_agreement(
    dagster_status: str,
    task_statuses: list[str],
    expected: tuple[str | None, str | None, str | None],
) -> None:
    assert reconciled_core_run_status(dagster_status, task_statuses) == expected
