import asyncio
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request
from kombu.exceptions import OperationalError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.pipeline import (
    Pipeline,
    PipelineDeadLetter,
    PipelineRun,
    PipelineRunMetric,
    PipelineTask,
    PipelineTaskAttempt,
    PipelineTaskLog,
    PipelineVersion,
)

router = APIRouter(tags=["pipeline-runs"])


@router.get("/workspaces/{workspace_id}/pipeline-runs")
async def list_runs(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    status: str | None = Query(default=None, max_length=32),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    statement = (
        select(PipelineRun, Pipeline.name)
        .join(Pipeline, Pipeline.id == PipelineRun.pipeline_id)
        .where(PipelineRun.workspace_id == workspace_id)
    )
    count_statement = (
        select(func.count())
        .select_from(PipelineRun)
        .where(PipelineRun.workspace_id == workspace_id)
    )
    if status:
        statement = statement.where(PipelineRun.status == status)
        count_statement = count_statement.where(PipelineRun.status == status)
    rows = (
        await session.execute(
            statement.order_by(PipelineRun.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    total = int((await session.execute(count_statement)).scalar_one())
    data = [
        {
            "id": str(run.id),
            "pipeline_id": str(run.pipeline_id),
            "pipeline_name": pipeline_name,
            "pipeline_version_id": str(run.pipeline_version_id),
            "trigger_type": run.trigger_type,
            "status": run.status,
            "started_at": run.started_at.isoformat() if run.started_at else None,
            "completed_at": run.completed_at.isoformat() if run.completed_at else None,
            "duration_ms": run.duration_ms,
            "created_at": run.created_at.isoformat(),
        }
        for run, pipeline_name in rows
    ]
    return {
        "data": data,
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipeline-runs/{run_id}")
async def get_run(
    workspace_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    result = await session.execute(
        select(PipelineRun, Pipeline.name)
        .join(Pipeline, Pipeline.id == PipelineRun.pipeline_id)
        .where(PipelineRun.id == run_id, PipelineRun.workspace_id == workspace_id)
    )
    record = result.one_or_none()
    if record is None:
        raise ResourceNotFound("The requested pipeline run was not found.")
    row, pipeline_name = record
    data = {
        "id": str(row.id),
        "pipeline_id": str(row.pipeline_id),
        "pipeline_name": pipeline_name,
        "pipeline_version_id": str(row.pipeline_version_id),
        "trigger_type": row.trigger_type,
        "status": row.status,
        "started_at": row.started_at.isoformat() if row.started_at else None,
        "completed_at": row.completed_at.isoformat() if row.completed_at else None,
        "duration_ms": row.duration_ms,
        "records_extracted": row.records_extracted,
        "records_processed": row.records_processed,
        "records_failed": row.records_failed,
        "error_code": row.error_code,
        "error_summary": row.error_summary,
    }
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipeline-runs/{run_id}/tasks")
async def list_tasks(
    workspace_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.id == run_id, PipelineRun.workspace_id == workspace_id
        )
    )
    if run is None:
        raise ResourceNotFound("The requested pipeline run was not found.")
    rows = list(
        (
            await session.execute(
                select(PipelineTask)
                .where(
                    PipelineTask.pipeline_run_id == run_id,
                    PipelineTask.workspace_id == workspace_id,
                )
                .order_by(PipelineTask.created_at)
            )
        ).scalars()
    )
    attempts: list[PipelineTaskAttempt] = []
    if rows:
        attempts = list(
            (
                await session.scalars(
                    select(PipelineTaskAttempt)
                    .where(
                        PipelineTaskAttempt.workspace_id == workspace_id,
                        PipelineTaskAttempt.pipeline_task_id.in_([row.id for row in rows]),
                    )
                    .order_by(PipelineTaskAttempt.attempt_number)
                )
            ).all()
        )
    attempts_by_task: dict[UUID, list[PipelineTaskAttempt]] = {}
    for attempt in attempts:
        attempts_by_task.setdefault(attempt.pipeline_task_id, []).append(attempt)
    data = [
        {
            "id": str(row.id),
            "node_id": row.node_id,
            "task_type": row.task_type,
            "status": row.status,
            "attempt_number": row.attempt_number,
            "records_processed": row.records_processed,
            "attempts": [
                {
                    "attempt_number": attempt.attempt_number,
                    "status": attempt.status,
                    "worker_id": attempt.worker_id,
                    "queued_at": attempt.created_at.isoformat(),
                    "started_at": (attempt.started_at.isoformat() if attempt.started_at else None),
                    "completed_at": (
                        attempt.completed_at.isoformat() if attempt.completed_at else None
                    ),
                    "duration_ms": attempt.duration_ms,
                    "error_code": attempt.error_code,
                    "error_summary": attempt.error_summary,
                }
                for attempt in attempts_by_task.get(row.id, [])
            ],
        }
        for row in rows
    ]
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipeline-runs/{run_id}/logs")
async def list_run_logs(
    workspace_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(100, ge=1, le=500),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.id == run_id,
            PipelineRun.workspace_id == workspace_id,
        )
    )
    if run is None:
        raise ResourceNotFound("The requested pipeline run was not found.")
    statement = (
        select(PipelineTaskLog)
        .where(
            PipelineTaskLog.workspace_id == workspace_id,
            PipelineTaskLog.pipeline_run_id == run_id,
        )
        .order_by(PipelineTaskLog.created_at.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    logs = (await session.scalars(statement)).all()
    return {
        "data": [
            {
                "id": str(log.id),
                "task_id": str(log.pipeline_task_id) if log.pipeline_task_id else None,
                "level": log.level,
                "message": log.message,
                "metadata": log.metadata_,
                "created_at": log.created_at.isoformat(),
            }
            for log in logs
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipeline-runs/{run_id}/metrics")
async def get_run_metrics(
    workspace_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    metric = await session.scalar(
        select(PipelineRunMetric).where(
            PipelineRunMetric.workspace_id == workspace_id,
            PipelineRunMetric.pipeline_run_id == run_id,
        )
    )
    if metric is None:
        return {
            "data": {
                "pipeline_run_id": str(run_id),
                "queued_ms": 0,
                "execution_ms": 0,
                "task_count": 0,
                "succeeded_tasks": 0,
                "failed_tasks": 0,
                "skipped_tasks": 0,
                "retry_count": 0,
                "records_extracted": 0,
                "records_processed": 0,
                "records_failed": 0,
            },
            "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
        }
    return {
        "data": {
            "pipeline_run_id": str(metric.pipeline_run_id),
            "queued_ms": metric.queued_ms,
            "execution_ms": metric.execution_ms,
            "task_count": metric.task_count,
            "succeeded_tasks": metric.succeeded_tasks,
            "failed_tasks": metric.failed_tasks,
            "skipped_tasks": metric.skipped_tasks,
            "retry_count": metric.retry_count,
            "records_extracted": metric.records_extracted,
            "records_processed": metric.records_processed,
            "records_failed": metric.records_failed,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipeline-dead-letters")
async def list_dead_letters(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    status: str | None = Query(default=None, max_length=32),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    statement = select(PipelineDeadLetter).where(PipelineDeadLetter.workspace_id == workspace_id)
    if status:
        statement = statement.where(PipelineDeadLetter.status == status)
    rows = (
        await session.scalars(statement.order_by(PipelineDeadLetter.created_at.desc()).limit(100))
    ).all()
    return {
        "data": [
            {
                "id": str(row.id),
                "pipeline_run_id": str(row.pipeline_run_id),
                "pipeline_task_id": str(row.pipeline_task_id) if row.pipeline_task_id else None,
                "source": row.source,
                "status": row.status,
                "error_code": row.error_code,
                "error_summary": row.error_summary,
                "retry_count": row.retry_count,
                "resolved_at": row.resolved_at.isoformat() if row.resolved_at else None,
                "created_at": row.created_at.isoformat(),
            }
            for row in rows
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/workspaces/{workspace_id}/pipeline-runs/{run_id}/cancel")
async def cancel_run(
    workspace_id: UUID,
    run_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.execute")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.id == run_id,
            PipelineRun.workspace_id == workspace_id,
        )
    )
    if run is None:
        raise ResourceNotFound("The requested pipeline run was not found.")
    if run.status not in {"queued", "starting", "running"}:
        raise ConflictError("Only queued or active pipeline executions can be cancelled.")
    if run.status == "queued":
        run.status = "cancelled"
        run.completed_at = datetime.now(UTC)
    else:
        run.metadata_ = {**run.metadata_, "cancel_requested": True}
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="pipeline.run_cancellation_requested",
            resource_type="pipeline_run",
            resource_id=run.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Pipeline cancellation requested",
            metadata={},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    return {
        "data": {
            "id": str(run.id),
            "status": run.status,
            "cancellation_requested": True,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post(
    "/workspaces/{workspace_id}/pipeline-dead-letters/{dead_letter_id}/retry",
    status_code=202,
)
async def retry_dead_letter(
    workspace_id: UUID,
    dead_letter_id: UUID,
    request: Request,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=255),
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.execute")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dead_letter = await session.scalar(
        select(PipelineDeadLetter)
        .where(
            PipelineDeadLetter.id == dead_letter_id,
            PipelineDeadLetter.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    if dead_letter is None:
        raise ResourceNotFound("The requested dead-letter record was not found.")
    if dead_letter.status != "pending":
        raise ConflictError("Only pending dead-letter records can be retried.")
    source_run = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.id == dead_letter.pipeline_run_id,
            PipelineRun.workspace_id == workspace_id,
        )
    )
    if source_run is None:
        raise ResourceNotFound("The source pipeline run was not found.")
    existing = await session.scalar(
        select(PipelineRun)
        .where(
            PipelineRun.workspace_id == workspace_id,
            PipelineRun.idempotency_key == idempotency_key,
        )
        .with_for_update()
    )
    if existing is not None:
        if existing.metadata_.get("dead_letter_id") != str(dead_letter.id):
            raise ConflictError("Idempotency key was already used for another retry.")
        retry = existing
        if retry.status != "queued" and retry.error_code != "ORCHESTRATION_QUEUE_UNAVAILABLE":
            return {
                "data": {"id": str(retry.id), "status": retry.status},
                "meta": {"request_id": context.correlation_id},
            }
        retry.status = "queued"
        retry.error_code = None
        retry.error_summary = None
        retry.completed_at = None
    else:
        retry = PipelineRun(
            workspace_id=workspace_id,
            pipeline_id=source_run.pipeline_id,
            pipeline_version_id=source_run.pipeline_version_id,
            trigger_type="dead_letter_retry",
            trigger_identifier=str(dead_letter.id),
            initiated_by=context.membership.user_id if context.membership else None,
            correlation_id=context.correlation_id,
            execution_parameters=source_run.execution_parameters,
            status="queued",
            idempotency_key=idempotency_key,
            timeout_seconds=source_run.timeout_seconds,
            max_attempts=max(source_run.max_attempts, 1),
            metadata_={"dead_letter_id": str(dead_letter.id)},
        )
        dead_letter.retry_count += 1
        session.add(retry)
    dead_letter.status = "retrying"
    await session.commit()
    await session.refresh(retry)
    try:
        from ....tasks.orchestration import execute_pipeline_run_task

        await asyncio.to_thread(
            execute_pipeline_run_task.apply_async,  # pyright: ignore[reportFunctionMemberAccess]
            args=[str(retry.id)],
            task_id=str(retry.id),
        )
    except OperationalError as exc:
        retry.status = "failed"
        retry.error_code = "ORCHESTRATION_QUEUE_UNAVAILABLE"
        retry.error_summary = "The orchestration queue did not accept the dead-letter retry."
        retry.completed_at = datetime.now(UTC)
        dead_letter.status = "pending"
        await session.commit()
        raise ConflictError(
            "The dead-letter retry was recorded but the queue is unavailable."
        ) from exc
    return {
        "data": {"id": str(retry.id), "status": retry.status},
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipeline-runs/{run_id}/replay", status_code=202)
async def replay_run(
    workspace_id: UUID,
    run_id: UUID,
    request: Request,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=255),
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.execute")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source_run = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.id == run_id,
            PipelineRun.workspace_id == workspace_id,
        )
    )
    if source_run is None:
        raise ResourceNotFound("The requested pipeline run was not found.")
    if source_run.status not in {
        "succeeded",
        "partially_succeeded",
        "failed",
        "cancelled",
        "timed_out",
    }:
        raise ConflictError("Only a terminal pipeline run can be replayed.")
    source_pipeline_id = source_run.pipeline_id
    source_version_id = source_run.pipeline_version_id
    source_parameters = source_run.execution_parameters
    existing = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.workspace_id == workspace_id,
            PipelineRun.idempotency_key == idempotency_key,
        )
    )
    if existing is not None:
        if (
            existing.pipeline_id != source_pipeline_id
            or existing.trigger_type != "replay"
            or existing.trigger_identifier != str(source_run.id)
        ):
            raise ConflictError("The idempotency key was already used for another execution.")
        return {
            "data": {
                "id": str(existing.id),
                "status": existing.status,
                "pipeline_version_id": str(existing.pipeline_version_id),
            },
            "meta": {"request_id": context.correlation_id},
        }
    pipeline = await session.scalar(
        select(Pipeline)
        .where(
            Pipeline.id == source_pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if pipeline is None:
        raise ResourceNotFound("The source pipeline is unavailable.")
    if pipeline.status != "published":
        raise ConflictError("The pipeline must be published before a run can be replayed.")
    version = await session.scalar(
        select(PipelineVersion).where(
            PipelineVersion.id == source_version_id,
            PipelineVersion.pipeline_id == source_pipeline_id,
            PipelineVersion.workspace_id == workspace_id,
            PipelineVersion.published_at.is_not(None),
        )
    )
    if version is None:
        raise ConflictError("The pipeline version from the source run is unavailable.")
    from .pipelines import _validate_resources  # pyright: ignore[reportPrivateUsage]

    validation = await _validate_resources(session, workspace_id, version.definition)
    if validation["valid"] is not True:
        raise ConflictError("The source pipeline version can no longer be executed.")
    replay = PipelineRun(
        workspace_id=workspace_id,
        pipeline_id=source_pipeline_id,
        pipeline_version_id=source_version_id,
        trigger_type="replay",
        trigger_identifier=str(source_run.id),
        initiated_by=context.membership.user_id if context.membership else None,
        correlation_id=context.correlation_id,
        execution_parameters=source_parameters,
        status="queued",
        idempotency_key=idempotency_key,
        timeout_seconds=source_run.timeout_seconds,
        max_attempts=source_run.max_attempts,
        metadata_={},
    )
    session.add(replay)
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="pipeline.run_replayed",
            resource_type="pipeline_run",
            resource_id=source_run.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Pipeline run replay submitted",
            metadata={"replay_run_id": str(replay.id)},
            created_at=datetime.now(UTC),
        )
    )
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        existing = await session.scalar(
            select(PipelineRun).where(
                PipelineRun.workspace_id == workspace_id,
                PipelineRun.idempotency_key == idempotency_key,
            )
        )
        if existing is None:
            raise ConflictError("Pipeline replay could not be submitted.") from exc
        if (
            existing.pipeline_id != source_pipeline_id
            or existing.trigger_type != "replay"
            or existing.trigger_identifier != str(run_id)
        ):
            raise ConflictError(
                "The idempotency key was already used for another pipeline."
            ) from exc
        replay = existing
    await session.refresh(replay)
    try:
        from ....tasks.orchestration import execute_pipeline_run_task

        await asyncio.to_thread(
            execute_pipeline_run_task.apply_async,  # pyright: ignore[reportFunctionMemberAccess]
            args=[str(replay.id)],
            task_id=str(replay.id),
        )
    except OperationalError as exc:
        replay.status = "failed"
        replay.error_code = "ORCHESTRATION_QUEUE_UNAVAILABLE"
        replay.error_summary = "The orchestration queue did not accept the replay."
        replay.completed_at = datetime.now(UTC)
        await session.commit()
        raise ConflictError(
            "The replay was recorded but the orchestration queue is unavailable."
        ) from exc
    return {
        "data": {
            "id": str(replay.id),
            "status": replay.status,
            "pipeline_version_id": str(replay.pipeline_version_id),
        },
        "meta": {"request_id": context.correlation_id},
    }
