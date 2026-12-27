from __future__ import annotations

import asyncio
import hashlib
import json
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import APIRouter, Depends, Header, Query, Request
from kombu.exceptions import OperationalError
from platform_shared import get_settings
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.connector import DataSource
from ....models.pipeline import (
    Pipeline,
    PipelineRun,
    PipelineSchedule,
    PipelineScheduleOccurrence,
    PipelineVersion,
)
from ....orchestration.dag import DagValidationError, validate_definition
from ....orchestration.scheduling import next_occurrence, validate_schedule

router = APIRouter(tags=["pipeline-schedules"])


class ScheduleCreate(BaseModel):
    cron_expression: str = Field(min_length=1, max_length=255)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
    enabled: bool = True
    start_at: datetime | None = None
    end_at: datetime | None = None
    misfire_policy: str = Field(default="skip", pattern=r"^(skip|latest|catch_up)$")
    overlap_policy: str = Field(default="skip", pattern=r"^(allow|queue|skip|cancel_previous)$")
    max_catch_up: int = Field(default=5, ge=1, le=25)
    execution_parameters: dict[str, object] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_values(self) -> ScheduleCreate:
        validate_schedule(self.cron_expression, self.timezone)
        _validate_schedule_dates(self.start_at, self.end_at)
        _reject_sensitive_values(self.execution_parameters)
        if len(json.dumps(self.execution_parameters, default=str).encode("utf-8")) > 32_768:
            raise ValueError("Schedule parameters exceed the 32 KiB limit.")
        return self


class ScheduleUpdate(BaseModel):
    cron_expression: str | None = Field(default=None, min_length=1, max_length=255)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    enabled: bool | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    misfire_policy: str | None = Field(default=None, pattern=r"^(skip|latest|catch_up)$")
    overlap_policy: str | None = Field(
        default=None, pattern=r"^(allow|queue|skip|cancel_previous)$"
    )
    max_catch_up: int | None = Field(default=None, ge=1, le=25)
    execution_parameters: dict[str, object] | None = None

    @model_validator(mode="after")
    def reject_secrets(self) -> ScheduleUpdate:
        if self.execution_parameters is not None:
            _reject_sensitive_values(self.execution_parameters)
        return self


class ScheduleBackfill(BaseModel):
    start_at: datetime = Field(...)
    end_at: datetime = Field(...)
    execution_parameters: dict[str, object] = Field(default_factory=dict)

    @model_validator(mode="after")
    def reject_secrets(self) -> ScheduleBackfill:
        _reject_sensitive_values(self.execution_parameters)
        if len(json.dumps(self.execution_parameters, default=str).encode("utf-8")) > 32_768:
            raise ValueError("Backfill parameters exceed the 32 KiB limit.")
        return self


def _validate_schedule_dates(start_at: datetime | None, end_at: datetime | None) -> None:
    if start_at is not None and start_at.tzinfo is None:
        raise ValueError("Schedule start_at must include a timezone.")
    if end_at is not None and end_at.tzinfo is None:
        raise ValueError("Schedule end_at must include a timezone.")
    if start_at is not None and end_at is not None and end_at <= start_at:
        raise ValueError("Schedule end_at must be later than start_at.")


def _reject_sensitive_values(value: object) -> None:
    if _contains_sensitive_value(value):
        raise ValueError("Schedule parameters must not contain credentials.")


def _contains_sensitive_value(value: object) -> bool:
    if isinstance(value, Mapping):
        mapping = cast(Mapping[str, object], value)
        parts = ("password", "token", "secret", "api_key", "authorization")
        return any(
            any(part in key.lower() for part in parts) or _contains_sensitive_value(item)
            for key, item in mapping.items()
        )
    if isinstance(value, list):
        return any(_contains_sensitive_value(item) for item in cast(list[object], value))
    return False


def _schedule_document(schedule: PipelineSchedule) -> dict[str, object]:
    return {
        "id": str(schedule.id),
        "pipeline_id": str(schedule.pipeline_id),
        "schedule_type": schedule.schedule_type,
        "cron_expression": schedule.cron_expression,
        "timezone": schedule.timezone,
        "enabled": schedule.enabled,
        "start_at": schedule.start_at.isoformat() if schedule.start_at else None,
        "end_at": schedule.end_at.isoformat() if schedule.end_at else None,
        "next_run_at": schedule.next_run_at.isoformat() if schedule.next_run_at else None,
        "last_run_at": schedule.last_run_at.isoformat() if schedule.last_run_at else None,
        "misfire_policy": schedule.misfire_policy,
        "overlap_policy": schedule.overlap_policy,
        "max_catch_up": schedule.max_catch_up,
        "skipped_occurrences": schedule.skipped_occurrences,
        "execution_parameters": schedule.execution_parameters,
    }


async def _load_schedule(
    session: AsyncSession, workspace_id: UUID, pipeline_id: UUID, schedule_id: UUID
) -> PipelineSchedule:
    schedule = await session.scalar(
        select(PipelineSchedule).where(
            PipelineSchedule.id == schedule_id,
            PipelineSchedule.workspace_id == workspace_id,
            PipelineSchedule.pipeline_id == pipeline_id,
        )
    )
    if schedule is None:
        raise ResourceNotFound("The requested pipeline schedule was not found.")
    return schedule


async def _validate_published_pipeline(session: AsyncSession, pipeline: Pipeline) -> None:
    if pipeline.status != "published" or pipeline.published_version_id is None:
        raise ConflictError("An enabled schedule requires a published pipeline.")
    version = await session.scalar(
        select(PipelineVersion).where(
            PipelineVersion.id == pipeline.published_version_id,
            PipelineVersion.pipeline_id == pipeline.id,
            PipelineVersion.workspace_id == pipeline.workspace_id,
        )
    )
    if version is None or version.published_at is None:
        raise ConflictError("The pipeline's published version is unavailable.")
    try:
        validate_definition(version.definition)
    except DagValidationError as exc:
        raise ConflictError("The published pipeline definition is invalid.") from exc
    raw_nodes = version.definition.get("nodes", [])
    nodes = cast(list[object], raw_nodes) if isinstance(raw_nodes, list) else []
    for raw_node in nodes:
        if not isinstance(raw_node, Mapping):
            continue
        node = cast(Mapping[str, object], raw_node)
        if node.get("type") not in {
            "source.extract",
            "source.test_connection",
            "source.discover_schema",
        }:
            continue
        config = node.get("config")
        config_mapping: Mapping[str, object] = (
            cast(Mapping[str, object], config) if isinstance(config, Mapping) else {}
        )
        source_id = config_mapping.get("source_id")
        try:
            parsed_source_id = UUID(str(source_id))
        except ValueError as exc:
            raise ConflictError("A published source reference is invalid.") from exc
        source = await session.scalar(
            select(DataSource).where(
                DataSource.id == parsed_source_id,
                DataSource.workspace_id == pipeline.workspace_id,
                DataSource.deleted_at.is_(None),
            )
        )
        if source is None:
            raise ConflictError("A published source is unavailable in this workspace.")


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/schedules", status_code=201)
async def create_schedule(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: ScheduleCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await session.scalar(
        select(Pipeline)
        .where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    if pipeline.status == "archived":
        raise ConflictError("An archived pipeline cannot have a schedule.")
    if payload.enabled:
        await _validate_published_pipeline(session, pipeline)
    anchor = max(
        datetime.now(UTC),
        payload.start_at.astimezone(UTC) if payload.start_at else datetime.now(UTC),
    )
    next_run = next_occurrence(payload.cron_expression, payload.timezone, anchor)
    if payload.end_at and next_run > payload.end_at.astimezone(UTC):
        raise ConflictError("The schedule has no occurrence before its end date.")
    schedule = PipelineSchedule(
        workspace_id=workspace_id,
        pipeline_id=pipeline_id,
        schedule_type="cron",
        cron_expression=payload.cron_expression,
        timezone=payload.timezone,
        enabled=payload.enabled,
        start_at=payload.start_at,
        end_at=payload.end_at,
        next_run_at=next_run if payload.enabled else None,
        misfire_policy=payload.misfire_policy,
        overlap_policy=payload.overlap_policy,
        max_catch_up=payload.max_catch_up,
        execution_parameters=payload.execution_parameters,
    )
    session.add(schedule)
    await session.flush()
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="pipeline.schedule_created",
            resource_type="pipeline_schedule",
            resource_id=schedule.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Pipeline schedule created",
            metadata={"pipeline_id": str(pipeline_id), "enabled": schedule.enabled},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(schedule)
    return {
        "data": _schedule_document(schedule),
        "meta": {
            "request_id": context.correlation_id
            or getattr(request.state, "correlation_id", "unknown")
        },
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}/schedules")
async def list_schedules(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await session.scalar(
        select(Pipeline).where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
        )
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    schedules = (
        await session.scalars(
            select(PipelineSchedule)
            .where(
                PipelineSchedule.workspace_id == workspace_id,
                PipelineSchedule.pipeline_id == pipeline_id,
            )
            .order_by(PipelineSchedule.created_at.desc())
        )
    ).all()
    return {
        "data": [_schedule_document(item) for item in schedules],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.patch("/workspaces/{workspace_id}/pipelines/{pipeline_id}/schedules/{schedule_id}")
async def update_schedule(
    workspace_id: UUID,
    pipeline_id: UUID,
    schedule_id: UUID,
    payload: ScheduleUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await session.scalar(
        select(Pipeline)
        .where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    schedule = await session.scalar(
        select(PipelineSchedule)
        .where(
            PipelineSchedule.id == schedule_id,
            PipelineSchedule.workspace_id == workspace_id,
            PipelineSchedule.pipeline_id == pipeline_id,
        )
        .with_for_update()
    )
    if schedule is None:
        raise ResourceNotFound("The requested pipeline schedule was not found.")
    values = payload.model_dump(exclude_unset=True)
    non_nullable = (
        "cron_expression",
        "timezone",
        "enabled",
        "misfire_policy",
        "overlap_policy",
        "max_catch_up",
        "execution_parameters",
    )
    if any(field in values and values[field] is None for field in non_nullable):
        raise ConflictError("Required schedule fields cannot be null.")
    # A non-timing edit must not erase unaccounted occurrences while Beat is down.
    was_enabled = schedule.enabled
    timing_changed = any(
        field in values and values[field] != getattr(schedule, field)
        for field in ("cron_expression", "timezone", "start_at", "end_at")
    )
    for field, value in values.items():
        setattr(schedule, field, value)
    expression = schedule.cron_expression
    if expression is None:
        raise ConflictError("A schedule requires a cron expression.")
    try:
        validate_schedule(expression, schedule.timezone)
        _validate_schedule_dates(schedule.start_at, schedule.end_at)
    except ValueError as exc:
        raise ConflictError(str(exc)) from exc
    if schedule.enabled:
        await _validate_published_pipeline(session, pipeline)
        next_run_at = schedule.next_run_at
        if not was_enabled or timing_changed or next_run_at is None:
            now = datetime.now(UTC)
            anchor = max(now, schedule.start_at.astimezone(UTC) if schedule.start_at else now)
            next_run_at = next_occurrence(expression, schedule.timezone, anchor)
            schedule.next_run_at = next_run_at
        if schedule.end_at and next_run_at > schedule.end_at.astimezone(UTC):
            raise ConflictError("The schedule has no occurrence before its end date.")
    else:
        schedule.next_run_at = None
        pending = (
            await session.scalars(
                select(PipelineScheduleOccurrence).where(
                    PipelineScheduleOccurrence.schedule_id == schedule.id,
                    PipelineScheduleOccurrence.status == "queued",
                    PipelineScheduleOccurrence.pipeline_run_id.is_(None),
                )
            )
        ).all()
        for occurrence in pending:
            occurrence.status = "skipped"
            occurrence.detail = "Skipped because the schedule was disabled."
        schedule.skipped_occurrences += len(pending)
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="pipeline.schedule_updated",
            resource_type="pipeline_schedule",
            resource_id=schedule.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Pipeline schedule updated",
            metadata={"pipeline_id": str(pipeline_id), "enabled": schedule.enabled},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(schedule)
    return {
        "data": _schedule_document(schedule),
        "meta": {
            "request_id": context.correlation_id
            or getattr(request.state, "correlation_id", "unknown")
        },
    }


@router.get(
    "/workspaces/{workspace_id}/pipelines/{pipeline_id}/schedules/{schedule_id}/occurrences"
)
async def list_schedule_occurrences(
    workspace_id: UUID,
    pipeline_id: UUID,
    schedule_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _load_schedule(session, workspace_id, pipeline_id, schedule_id)
    statement = (
        select(PipelineScheduleOccurrence)
        .where(
            PipelineScheduleOccurrence.workspace_id == workspace_id,
            PipelineScheduleOccurrence.schedule_id == schedule_id,
        )
        .order_by(PipelineScheduleOccurrence.scheduled_for.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = (await session.scalars(statement)).all()
    data = [
        {
            "id": str(row.id),
            "scheduled_for": row.scheduled_for.isoformat(),
            "status": row.status,
            "pipeline_run_id": str(row.pipeline_run_id) if row.pipeline_run_id else None,
            "detail": row.detail,
        }
        for row in rows
    ]
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post(
    "/workspaces/{workspace_id}/pipelines/{pipeline_id}/schedules/{schedule_id}/backfills",
    status_code=202,
)
async def create_schedule_backfill(
    workspace_id: UUID,
    pipeline_id: UUID,
    schedule_id: UUID,
    payload: ScheduleBackfill,
    request: Request,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=255),
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.execute")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if payload.start_at.tzinfo is None or payload.end_at.tzinfo is None:
        raise ConflictError("Backfill bounds must include timezone information.")
    if payload.end_at <= payload.start_at:
        raise ConflictError("Backfill end_at must be later than start_at.")
    schedule = await _load_schedule(session, workspace_id, pipeline_id, schedule_id)
    if not schedule.enabled or schedule.cron_expression is None:
        raise ConflictError("Only enabled schedules can be backfilled.")
    pipeline = await session.scalar(
        select(Pipeline).where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
    )
    if pipeline is None or pipeline.status != "published" or pipeline.published_version_id is None:
        raise ConflictError("The schedule pipeline must be published.")
    version = await session.scalar(
        select(PipelineVersion).where(
            PipelineVersion.id == pipeline.published_version_id,
            PipelineVersion.pipeline_id == pipeline_id,
            PipelineVersion.workspace_id == workspace_id,
            PipelineVersion.published_at.is_not(None),
        )
    )
    if version is None:
        raise ConflictError("The published pipeline version is unavailable.")

    start_at = payload.start_at.astimezone(UTC)
    end_at = payload.end_at.astimezone(UTC)
    request_fingerprint = hashlib.sha256(
        json.dumps(
            {
                "start_at": start_at.isoformat(),
                "end_at": end_at.isoformat(),
                "execution_parameters": payload.execution_parameters,
            },
            sort_keys=True,
            separators=(",", ":"),
            default=str,
        ).encode("utf-8")
    ).hexdigest()
    backfill_id = uuid5(
        NAMESPACE_URL,
        f"core:backfill:{workspace_id}:{schedule_id}:{idempotency_key}",
    )
    existing_runs = cast(
        list[PipelineRun],
        (
            await session.scalars(
                select(PipelineRun).where(
                    PipelineRun.workspace_id == workspace_id,
                    PipelineRun.backfill_id == backfill_id,
                )
            )
        ).all(),
    )
    if existing_runs:
        if any(
            run.metadata_.get("request_fingerprint") != request_fingerprint for run in existing_runs
        ):
            raise ConflictError(
                "Idempotency key was already used for a different backfill request."
            )
        runs = existing_runs
    else:
        scheduled = next_occurrence(
            schedule.cron_expression,
            schedule.timezone,
            start_at - timedelta(microseconds=1),
        )
        runs: list[PipelineRun] = []
        while scheduled <= end_at:
            if len(runs) >= 100:
                raise ConflictError("A backfill cannot create more than 100 occurrences.")
            key = f"backfill:{backfill_id}:{scheduled.isoformat()}"
            run = PipelineRun(
                workspace_id=workspace_id,
                pipeline_id=pipeline_id,
                pipeline_version_id=version.id,
                trigger_type="backfill",
                trigger_identifier=str(schedule.id),
                initiated_by=context.membership.user_id if context.membership else None,
                correlation_id=context.correlation_id,
                execution_parameters=payload.execution_parameters,
                status="queued",
                idempotency_key=key,
                backfill_id=backfill_id,
                timeout_seconds=get_settings().orchestration_task_timeout_seconds,
                max_attempts=get_settings().orchestration_max_attempts,
                metadata_={
                    "scheduled_for": scheduled.isoformat(),
                    "request_fingerprint": request_fingerprint,
                },
            )
            session.add(run)
            runs.append(run)
            scheduled = next_occurrence(
                schedule.cron_expression,
                schedule.timezone,
                scheduled,
            )
    if not runs:
        raise ConflictError("No schedule occurrences matched the backfill bounds.")
    await session.commit()
    dispatched = 0
    failed = 0
    from ....tasks.orchestration import execute_pipeline_run_task

    for run in runs:
        await session.refresh(run)
        if run.error_code == "ORCHESTRATION_QUEUE_UNAVAILABLE":
            run.status = "queued"
            run.error_code = None
            run.error_summary = None
            run.completed_at = None
        if run.status != "queued":
            continue
        try:
            await asyncio.to_thread(
                execute_pipeline_run_task.apply_async,  # pyright: ignore[reportFunctionMemberAccess]
                args=[str(run.id)],
                task_id=str(run.id),
            )
            dispatched += 1
        except OperationalError:
            run.status = "failed"
            run.error_code = "ORCHESTRATION_QUEUE_UNAVAILABLE"
            run.error_summary = "The orchestration queue did not accept the backfill run."
            run.completed_at = datetime.now(UTC)
            failed += 1
    await session.commit()
    return {
        "data": {
            "backfill_id": str(backfill_id),
            "requested": len(runs),
            "dispatched": dispatched,
            "failed": failed,
        },
        "meta": {"request_id": context.correlation_id},
    }
