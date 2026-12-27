from __future__ import annotations

import asyncio
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

from kombu.exceptions import OperationalError
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.engine import SessionFactory
from ..models.connector import DataSource
from ..models.pipeline import (
    Pipeline,
    PipelineDeadLetter,
    PipelineRun,
    PipelineRunMetric,
    PipelineSchedule,
    PipelineScheduleOccurrence,
    PipelineTask,
    PipelineTaskAttempt,
    PipelineTaskLog,
    PipelineVersion,
)
from .dag import DagValidationError, validate_definition
from .dagster_adapter import get_persisted_dagster_status
from .scheduling import (
    MAX_MISFIRE_SCAN,
    MISFIRE_GRACE,
    next_occurrence,
    previous_occurrence,
    select_misfire_occurrences,
)


async def process_due_schedules(now: datetime | None = None) -> dict[str, int]:
    if now is not None and now.tzinfo is None:
        raise ValueError("Scheduler timestamps must be timezone-aware.")
    as_of = (now or datetime.now(UTC)).astimezone(UTC)
    run_ids: list[tuple[UUID, UUID]] = []
    counters = {"dispatched": 0, "skipped": 0, "failed": 0}
    async with SessionFactory() as session:
        await _recover_stale_runs(session, as_of)
        pending_exists = (
            select(PipelineScheduleOccurrence.id)
            .where(
                PipelineScheduleOccurrence.schedule_id == PipelineSchedule.id,
                PipelineScheduleOccurrence.status == "queued",
            )
            .exists()
        )
        undelivered_run_exists = (
            select(PipelineScheduleOccurrence.id)
            .where(
                PipelineScheduleOccurrence.schedule_id == PipelineSchedule.id,
                PipelineScheduleOccurrence.status == "queued",
                PipelineScheduleOccurrence.pipeline_run_id.is_not(None),
            )
            .exists()
        )
        finished_exists = (
            select(PipelineScheduleOccurrence.id)
            .join(PipelineRun, PipelineRun.id == PipelineScheduleOccurrence.pipeline_run_id)
            .where(
                PipelineScheduleOccurrence.schedule_id == PipelineSchedule.id,
                PipelineScheduleOccurrence.status == "submitted",
                PipelineRun.status.in_(
                    ("succeeded", "partially_succeeded", "failed", "cancelled", "timed_out")
                ),
            )
            .exists()
        )
        candidates = cast(
            list[tuple[UUID, UUID]],
            (
                await session.execute(
                    select(PipelineSchedule.id, PipelineSchedule.pipeline_id)
                    .where(
                        or_(
                            and_(
                                PipelineSchedule.enabled.is_(True),
                                PipelineSchedule.next_run_at <= as_of,
                            ),
                            and_(PipelineSchedule.enabled.is_(True), pending_exists),
                            undelivered_run_exists,
                            finished_exists,
                        ),
                    )
                    .order_by(PipelineSchedule.next_run_at)
                    .limit(100)
                )
            ).all(),
        )
        pipeline_ids = sorted({pipeline_id for _, pipeline_id in candidates}, key=str)
        locked_pipeline_ids: set[UUID] = (
            set(
                cast(
                    list[UUID],
                    (
                        await session.scalars(
                            select(Pipeline.id)
                            .where(Pipeline.id.in_(pipeline_ids))
                            .order_by(Pipeline.id)
                            .with_for_update(skip_locked=True)
                        )
                    ).all(),
                )
            )
            if pipeline_ids
            else set()
        )
        schedule_ids = [schedule_id for schedule_id, _ in candidates]
        schedules: list[PipelineSchedule] = (
            cast(
                list[PipelineSchedule],
                (
                    await session.scalars(
                        select(PipelineSchedule)
                        .where(
                            PipelineSchedule.id.in_(schedule_ids),
                            PipelineSchedule.pipeline_id.in_(locked_pipeline_ids),
                        )
                        .order_by(PipelineSchedule.next_run_at)
                        .with_for_update(skip_locked=True)
                    )
                ).all(),
            )
            if schedule_ids and locked_pipeline_ids
            else []
        )
        for schedule in schedules:
            await _reconcile_occurrences(session, schedule)
            waiting_dispatches = cast(
                list[tuple[PipelineScheduleOccurrence, PipelineRun]],
                (
                    await session.execute(
                        select(PipelineScheduleOccurrence, PipelineRun)
                        .join(
                            PipelineRun,
                            PipelineRun.id == PipelineScheduleOccurrence.pipeline_run_id,
                        )
                        .where(
                            PipelineScheduleOccurrence.schedule_id == schedule.id,
                            PipelineScheduleOccurrence.status == "queued",
                            PipelineRun.status == "queued",
                        )
                        .order_by(PipelineScheduleOccurrence.scheduled_for)
                        .limit(10)
                        .with_for_update(skip_locked=True)
                    )
                ).all(),
            )
            for occurrence, run in waiting_dispatches:
                run_ids.append((run.id, occurrence.id))
            active = await _active_run(session, schedule)
            pending = await session.scalar(
                select(PipelineScheduleOccurrence)
                .where(
                    PipelineScheduleOccurrence.schedule_id == schedule.id,
                    PipelineScheduleOccurrence.status == "queued",
                    PipelineScheduleOccurrence.pipeline_run_id.is_(None),
                )
                .order_by(PipelineScheduleOccurrence.scheduled_for)
                .with_for_update(skip_locked=True)
            )
            if pending is not None and active is None:
                pending_run = await _create_run(session, schedule, pending)
                if pending_run is not None:
                    run_ids.append((pending_run.id, pending.id))
                    active = pending_run
                elif pending.status == "skipped":
                    schedule.skipped_occurrences += 1
                    counters["skipped"] += 1

            if schedule.next_run_at is None or schedule.next_run_at > as_of:
                continue
            if schedule.cron_expression is None:
                schedule.enabled = False
                schedule.next_run_at = None
                continue
            due, overflow = _due_occurrences(schedule, as_of)
            dispatch_times, skip_times = select_misfire_occurrences(
                due, schedule.misfire_policy, schedule.max_catch_up
            )
            if (
                len(due) == 1
                and as_of - due[0] > MISFIRE_GRACE
                and schedule.misfire_policy == "skip"
            ):
                dispatch_times = []
                skip_times = due
            if overflow and schedule.misfire_policy == "skip":
                dispatch_times = []
                skip_times = due
            for occurrence_time in skip_times:
                occurrence = await _record_occurrence(
                    session,
                    schedule,
                    occurrence_time,
                    status="skipped",
                    detail=(
                        "Skipped/coalesced by the configured misfire policy."
                        if overflow
                        else "Skipped by the configured misfire policy."
                    ),
                )
                if occurrence is not None:
                    counters["skipped"] += 1
                    schedule.skipped_occurrences += 1
            for occurrence_time in dispatch_times:
                occurrence = await _record_occurrence(
                    session, schedule, occurrence_time, status="queued"
                )
                if occurrence is None:
                    continue
                if active is not None and schedule.overlap_policy == "skip":
                    occurrence.status = "skipped"
                    occurrence.detail = "Skipped because a pipeline run was active."
                    counters["skipped"] += 1
                    schedule.skipped_occurrences += 1
                    continue
                if active is not None and schedule.overlap_policy == "allow":
                    run = await _create_run(session, schedule, occurrence)
                    if run is not None:
                        run_ids.append((run.id, occurrence.id))
                    continue
                if active is not None:
                    if schedule.overlap_policy == "cancel_previous":
                        active.metadata_ = {
                            **active.metadata_,
                            "cancel_requested": True,
                        }
                    continue
                run = await _create_run(session, schedule, occurrence)
                if run is not None:
                    run_ids.append((run.id, occurrence.id))
                    if schedule.overlap_policy != "allow":
                        active = run
                elif occurrence.status == "skipped":
                    schedule.skipped_occurrences += 1
                    counters["skipped"] += 1
            schedule.next_run_at = _next_after(schedule, as_of)
            next_run_at = schedule.next_run_at
            if (
                schedule.end_at
                and next_run_at is not None
                and next_run_at > schedule.end_at.astimezone(UTC)
            ):
                schedule.next_run_at = None
                schedule.enabled = False
            if dispatch_times:
                schedule.last_run_at = dispatch_times[-1]
        await session.commit()

    for run_id, occurrence_id in run_ids:
        try:
            await _dispatch_run(run_id)
        except OperationalError:
            async with SessionFactory() as session:
                run = await session.get(PipelineRun, run_id)
                occurrence = await session.get(PipelineScheduleOccurrence, occurrence_id)
                if run is not None and run.status == "queued":
                    run.status = "failed"
                    run.error_code = "SCHEDULE_DISPATCH_FAILED"
                    run.error_summary = "The orchestration queue did not accept the scheduled run."
                    run.completed_at = datetime.now(UTC)
                if occurrence is not None:
                    occurrence.status = "failed"
                    occurrence.detail = "The orchestration queue did not accept the run."
                await session.commit()
            counters["failed"] += 1
        else:
            async with SessionFactory() as session:
                occurrence = await session.get(PipelineScheduleOccurrence, occurrence_id)
                if occurrence is not None and occurrence.status == "queued":
                    occurrence.status = "submitted"
                await session.commit()
            counters["dispatched"] += 1
    return counters


async def _recover_stale_runs(session: AsyncSession, as_of: datetime) -> int:
    stale_running = (
        await session.scalars(
            select(PipelineRun).where(
                PipelineRun.status.in_(("starting", "running")),
                PipelineRun.started_at.is_not(None),
            )
        )
    ).all()
    recovered = 0
    for candidate in stale_running:
        run = await session.scalar(
            select(PipelineRun)
            .where(
                PipelineRun.id == candidate.id,
                PipelineRun.status.in_(("starting", "running")),
            )
            .with_for_update(skip_locked=True)
        )
        if run is None:
            continue
        started_at = run.started_at
        if started_at is None:
            continue
        timeout = max(1, run.timeout_seconds)
        if as_of - started_at <= timedelta(seconds=timeout):
            continue
        run_metadata = run.metadata_
        raw_dagster_metadata = run_metadata.get("dagster")
        dagster_metadata = (
            cast(dict[str, object], raw_dagster_metadata)
            if isinstance(raw_dagster_metadata, dict)
            else None
        )
        if dagster_metadata is not None and dagster_metadata.get("run_id") == str(run.id):
            dagster_status = await asyncio.to_thread(
                get_persisted_dagster_status,
                str(run.id),
            )
            run.metadata_ = {
                **run.metadata_,
                "dagster": {
                    **dagster_metadata,
                    "status": dagster_status or "NOT_FOUND",
                },
            }
            tasks: Sequence[PipelineTask] = ()
            if dagster_status in {"SUCCESS", "FAILURE", "CANCELED"}:
                tasks = (
                    await session.scalars(
                        select(PipelineTask).where(PipelineTask.pipeline_run_id == run.id)
                    )
                ).all()
            core_status, error_code, error_summary = reconciled_core_run_status(
                dagster_status,
                [task.status for task in tasks],
            )
            if core_status is not None:
                run.status = core_status
                run.error_code = error_code
                run.error_summary = error_summary
                run.completed_at = as_of
                run.duration_ms = int((as_of - started_at).total_seconds() * 1000)
                await _reconcile_active_tasks(
                    session,
                    run,
                    tasks,
                    core_status,
                    as_of,
                    error_code or "DAGSTER_RUN_FAILED",
                    error_summary or "Dagster execution did not complete successfully.",
                )
                records_extracted = 0
                for task in tasks:
                    value = task.metadata_.get("records_extracted")
                    if isinstance(value, int):
                        records_extracted += value
                run.records_extracted = records_extracted
                run.records_processed = sum(task.records_processed for task in tasks)
                await _persist_reconciled_run_metrics(session, run, tasks)
                await _reconcile_dead_letter_retry(session, run, as_of)
                if core_status == "failed":
                    dead_letter = await session.scalar(
                        select(PipelineDeadLetter).where(
                            PipelineDeadLetter.pipeline_run_id == run.id,
                            PipelineDeadLetter.source == "run",
                        )
                    )
                    if dead_letter is None:
                        session.add(
                            PipelineDeadLetter(
                                workspace_id=run.workspace_id,
                                pipeline_run_id=run.id,
                                source="run",
                                status="pending",
                                error_code=run.error_code or "DAGSTER_RUN_FAILED",
                                error_summary=run.error_summary or "Dagster execution failed.",
                                retry_count=0,
                                metadata_={
                                    "recovery": True,
                                    "dagster_status": dagster_status,
                                },
                            )
                        )
                recovered += 1
                continue
            else:
                dagster_status = None

        run.status = "timed_out"
        run.error_code = "RUN_EXECUTION_TIMEOUT"
        run.error_summary = "The run exceeded its configured execution timeout."
        run.completed_at = as_of
        run.duration_ms = int((as_of - started_at).total_seconds() * 1000)
        tasks = (
            await session.scalars(
                select(PipelineTask).where(PipelineTask.pipeline_run_id == run.id)
            )
        ).all()
        await _reconcile_active_tasks(
            session,
            run,
            tasks,
            "timed_out",
            as_of,
            "RUN_EXECUTION_TIMEOUT",
            "The run exceeded its configured execution timeout.",
        )
        run.records_extracted = sum(
            value
            for task in tasks
            if isinstance((value := task.metadata_.get("records_extracted")), int)
        )
        run.records_processed = sum(task.records_processed for task in tasks)
        await _persist_reconciled_run_metrics(session, run, tasks)
        await _reconcile_dead_letter_retry(session, run, as_of)
        dead_letter = await session.scalar(
            select(PipelineDeadLetter).where(
                PipelineDeadLetter.pipeline_run_id == run.id,
                PipelineDeadLetter.source == "run",
            )
        )
        if dead_letter is None:
            session.add(
                PipelineDeadLetter(
                    workspace_id=run.workspace_id,
                    pipeline_run_id=run.id,
                    source="run",
                    status="pending",
                    error_code="RUN_EXECUTION_TIMEOUT",
                    error_summary="The run exceeded its configured execution timeout.",
                    retry_count=0,
                    metadata_={"recovery": True},
                )
            )
        recovered += 1
    stale_queued = (
        await session.scalars(
            select(PipelineRun).where(
                PipelineRun.status == "queued",
                PipelineRun.created_at <= as_of - timedelta(minutes=15),
            )
        )
    ).all()
    for run in stale_queued:
        try:
            await _dispatch_run(run.id)
            recovered += 1
        except OperationalError:
            run.status = "failed"
            run.error_code = "ORCHESTRATION_QUEUE_UNAVAILABLE"
            run.error_summary = "The orchestration queue did not accept stale-run recovery."
            run.completed_at = as_of
    await session.commit()
    return recovered


async def _reconcile_dead_letter_retry(
    session: AsyncSession,
    run: PipelineRun,
    as_of: datetime,
) -> None:
    raw_dead_letter_id = run.metadata_.get("dead_letter_id")
    if not isinstance(raw_dead_letter_id, str):
        return
    try:
        dead_letter_id = UUID(raw_dead_letter_id)
    except ValueError as exc:
        raise RuntimeError("The dead-letter retry reference is invalid.") from exc
    dead_letter = await session.scalar(
        select(PipelineDeadLetter)
        .where(
            PipelineDeadLetter.id == dead_letter_id,
            PipelineDeadLetter.workspace_id == run.workspace_id,
        )
        .with_for_update()
    )
    if dead_letter is None:
        raise RuntimeError("The dead-letter retry record no longer exists.")
    if run.status == "succeeded":
        dead_letter.status = "resolved"
        dead_letter.resolved_at = as_of
    else:
        dead_letter.status = "pending"
        dead_letter.resolved_at = None
        if run.error_code is not None:
            dead_letter.error_code = run.error_code
        if run.error_summary is not None:
            dead_letter.error_summary = run.error_summary


async def _reconcile_active_tasks(
    session: AsyncSession,
    run: PipelineRun,
    tasks: Sequence[PipelineTask],
    run_status: str,
    as_of: datetime,
    error_code: str,
    error_summary: str,
) -> None:
    target_status = "cancelled" if run_status == "cancelled" else "failed"
    for task in tasks:
        task_was_active = task.status in {"queued", "running"}
        attempt_status = target_status
        if task_was_active:
            task.status = target_status
            task.error_code = error_code
            task.error_summary = error_summary
            task.completed_at = as_of
            if task.started_at is not None:
                task.duration_ms = max(
                    0,
                    int((as_of - task.started_at).total_seconds() * 1000),
                )
        elif task.status in {
            "succeeded",
            "failed",
            "skipped",
            "cancelled",
            "blocked",
            "timed_out",
        }:
            attempt_status = task.status
        attempts = (
            await session.scalars(
                select(PipelineTaskAttempt).where(
                    PipelineTaskAttempt.pipeline_task_id == task.id,
                    PipelineTaskAttempt.status.in_(("queued", "running")),
                )
            )
        ).all()
        for attempt in attempts:
            attempt.status = attempt_status
            if attempt_status in {"failed", "cancelled", "timed_out"}:
                attempt.error_code = error_code
                attempt.error_summary = error_summary
            attempt.completed_at = as_of
            if attempt.started_at is not None:
                attempt.duration_ms = max(
                    0,
                    int((as_of - attempt.started_at).total_seconds() * 1000),
                )
        if task_was_active:
            session.add(
                PipelineTaskLog(
                    workspace_id=run.workspace_id,
                    pipeline_run_id=run.id,
                    pipeline_task_id=task.id,
                    level="error" if target_status == "failed" else "warning",
                    message="Task state was finalized during stale-run reconciliation.",
                    metadata_={"error_code": error_code},
                )
            )


def reconciled_core_run_status(
    dagster_status: str | None,
    task_statuses: Sequence[str],
) -> tuple[str | None, str | None, str | None]:
    if dagster_status == "SUCCESS":
        if task_statuses and all(status in {"succeeded", "skipped"} for status in task_statuses):
            return "succeeded", None, None
        return (
            "failed",
            "DAGSTER_CORE_STATE_MISMATCH",
            "Dagster succeeded, but Core task state is incomplete or inconsistent.",
        )
    if dagster_status == "CANCELED":
        return "cancelled", "CANCELLED", "Dagster confirmed that the run was cancelled."
    if dagster_status == "FAILURE":
        return "failed", "DAGSTER_RUN_FAILED", "Dagster confirmed that pipeline execution failed."
    return None, None, None


async def _persist_reconciled_run_metrics(
    session: AsyncSession,
    run: PipelineRun,
    tasks: Sequence[PipelineTask],
) -> None:
    attempts = (
        await session.scalars(
            select(PipelineTaskAttempt)
            .join(PipelineTask, PipelineTaskAttempt.pipeline_task_id == PipelineTask.id)
            .where(PipelineTask.pipeline_run_id == run.id)
        )
    ).all()
    existing = await session.scalar(
        select(PipelineRunMetric).where(PipelineRunMetric.pipeline_run_id == run.id)
    )
    queued_ms = (
        int((run.started_at - run.created_at).total_seconds() * 1000)
        if run.started_at is not None
        else 0
    )
    values = {
        "queued_ms": max(0, queued_ms),
        "execution_ms": run.duration_ms or 0,
        "task_count": len(tasks),
        "succeeded_tasks": sum(task.status == "succeeded" for task in tasks),
        "failed_tasks": sum(task.status == "failed" for task in tasks),
        "skipped_tasks": sum(task.status == "skipped" for task in tasks),
        "retry_count": max(0, sum(attempt.attempt_number - 1 for attempt in attempts)),
        "records_extracted": run.records_extracted,
        "records_processed": run.records_processed,
        "records_failed": run.records_failed,
    }
    if existing is None:
        session.add(
            PipelineRunMetric(workspace_id=run.workspace_id, pipeline_run_id=run.id, **values)
        )
    else:
        for key, value in values.items():
            setattr(existing, key, value)


def _due_occurrences(schedule: PipelineSchedule, now: datetime) -> tuple[list[datetime], bool]:
    if schedule.next_run_at is None or schedule.cron_expression is None:
        return [], False
    # Missed occurrences are eligible only through the inclusive end window,
    # even if Beat resumes much later (including the overflow/coalescing path).
    if schedule.end_at is not None:
        now = min(now, schedule.end_at.astimezone(UTC))
    due: list[datetime] = []
    cursor = schedule.next_run_at.astimezone(UTC)
    for _ in range(MAX_MISFIRE_SCAN):
        if cursor > now:
            return due, False
        due.append(cursor)
        cursor = next_occurrence(schedule.cron_expression, schedule.timezone, cursor)
    if cursor > now:
        return due, False
    if schedule.misfire_policy == "skip":
        return due, True
    latest = previous_occurrence(
        schedule.cron_expression,
        schedule.timezone,
        now + timedelta(microseconds=1),
    )
    if schedule.misfire_policy == "latest":
        return [schedule.next_run_at.astimezone(UTC), latest], True
    selected: list[datetime] = []
    candidate = latest
    for _ in range(schedule.max_catch_up):
        if candidate < schedule.next_run_at:
            break
        selected.append(candidate)
        candidate = previous_occurrence(
            schedule.cron_expression,
            schedule.timezone,
            candidate,
        )
    return sorted({schedule.next_run_at.astimezone(UTC), *selected}), True


def _next_after(schedule: PipelineSchedule, now: datetime) -> datetime:
    if schedule.cron_expression is None:
        raise ValueError("Enabled schedules require a cron expression.")
    return next_occurrence(schedule.cron_expression, schedule.timezone, now)


async def _record_occurrence(
    session: AsyncSession,
    schedule: PipelineSchedule,
    scheduled_for: datetime,
    *,
    status: str,
    detail: str | None = None,
) -> PipelineScheduleOccurrence | None:
    existing = await session.scalar(
        select(PipelineScheduleOccurrence).where(
            PipelineScheduleOccurrence.schedule_id == schedule.id,
            PipelineScheduleOccurrence.scheduled_for == scheduled_for,
        )
    )
    if existing is not None:
        return None
    occurrence = PipelineScheduleOccurrence(
        workspace_id=schedule.workspace_id,
        schedule_id=schedule.id,
        scheduled_for=scheduled_for,
        status=status,
        detail=detail,
    )
    session.add(occurrence)
    await session.flush()
    return occurrence


async def _active_run(session: AsyncSession, schedule: PipelineSchedule) -> PipelineRun | None:
    await session.scalar(
        select(Pipeline.id)
        .where(
            Pipeline.id == schedule.pipeline_id,
            Pipeline.workspace_id == schedule.workspace_id,
        )
        .with_for_update()
    )
    return await session.scalar(
        select(PipelineRun)
        .where(
            PipelineRun.workspace_id == schedule.workspace_id,
            PipelineRun.pipeline_id == schedule.pipeline_id,
            PipelineRun.status.in_(("queued", "starting", "running", "cancelling")),
        )
        .order_by(PipelineRun.created_at)
        .limit(1)
    )


async def _create_run(
    session: AsyncSession,
    schedule: PipelineSchedule,
    occurrence: PipelineScheduleOccurrence,
) -> PipelineRun | None:
    pipeline = await session.scalar(
        select(Pipeline).where(
            Pipeline.id == schedule.pipeline_id,
            Pipeline.workspace_id == schedule.workspace_id,
            Pipeline.deleted_at.is_(None),
        )
    )
    if pipeline is None or pipeline.status != "published" or pipeline.published_version_id is None:
        if pipeline is not None and pipeline.status == "paused":
            occurrence.status = "skipped"
            occurrence.detail = "Skipped because the pipeline is paused."
            return None
        occurrence.status = "failed"
        occurrence.detail = "Pipeline has no active published version."
        return None
    version = await session.scalar(
        select(PipelineVersion).where(
            PipelineVersion.id == pipeline.published_version_id,
            PipelineVersion.pipeline_id == pipeline.id,
            PipelineVersion.workspace_id == schedule.workspace_id,
            PipelineVersion.published_at.is_not(None),
        )
    )
    if version is None:
        occurrence.status = "failed"
        occurrence.detail = "Published pipeline version is unavailable."
        return None
    try:
        validate_definition(version.definition)
    except DagValidationError:
        occurrence.status = "failed"
        occurrence.detail = "Published pipeline definition failed validation."
        return None
    nodes_value = version.definition.get("nodes", [])
    nodes = cast(list[object], nodes_value) if isinstance(nodes_value, list) else []
    for raw_node in nodes:
        if not isinstance(raw_node, dict):
            continue
        node = cast(dict[str, object], raw_node)
        if node.get("type") not in {
            "source.extract",
            "source.test_connection",
            "source.discover_schema",
        }:
            continue
        node_config = node.get("config")
        config = cast(dict[str, object], node_config) if isinstance(node_config, dict) else {}
        source_id = config.get("source_id")
        try:
            parsed_source_id = UUID(str(source_id))
        except (ValueError, AttributeError):
            occurrence.status = "failed"
            occurrence.detail = "A source resource reference is invalid."
            return None
        source = await session.scalar(
            select(DataSource).where(
                DataSource.id == parsed_source_id,
                DataSource.workspace_id == schedule.workspace_id,
                DataSource.deleted_at.is_(None),
            )
        )
        if source is None:
            occurrence.status = "failed"
            occurrence.detail = "A source resource is unavailable in this workspace."
            return None
    idempotency_key = f"schedule:{schedule.id}:{occurrence.scheduled_for.isoformat()}"
    run = PipelineRun(
        workspace_id=schedule.workspace_id,
        pipeline_id=schedule.pipeline_id,
        pipeline_version_id=version.id,
        trigger_type="scheduled",
        trigger_identifier=str(schedule.id),
        correlation_id=str(occurrence.id),
        execution_parameters=schedule.execution_parameters,
        status="queued",
        idempotency_key=idempotency_key,
        metadata_={},
    )
    session.add(run)
    await session.flush()
    occurrence.pipeline_run_id = run.id
    return run


async def _reconcile_occurrences(session: AsyncSession, schedule: PipelineSchedule) -> None:
    rows = (
        await session.execute(
            select(PipelineScheduleOccurrence, PipelineRun)
            .join(PipelineRun, PipelineRun.id == PipelineScheduleOccurrence.pipeline_run_id)
            .where(
                PipelineScheduleOccurrence.schedule_id == schedule.id,
                PipelineScheduleOccurrence.status.in_(("queued", "submitted")),
                PipelineRun.status.in_(
                    (
                        "starting",
                        "running",
                        "succeeded",
                        "partially_succeeded",
                        "failed",
                        "cancelled",
                        "timed_out",
                    )
                ),
            )
        )
    ).all()
    for occurrence, run in rows:
        occurrence.status = "submitted" if run.status in {"starting", "running"} else run.status


async def _dispatch_run(run_id: UUID) -> None:
    from ..tasks.orchestration import execute_pipeline_run_task

    await asyncio.to_thread(
        execute_pipeline_run_task.apply_async,  # pyright: ignore[reportFunctionMemberAccess]
        args=[str(run_id)],
        task_id=str(run_id),
    )
