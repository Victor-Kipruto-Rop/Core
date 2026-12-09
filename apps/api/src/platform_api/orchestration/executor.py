from __future__ import annotations

import asyncio
import json
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast
from uuid import UUID

from dagster import JobDefinition, build_reconstructable_job, multiprocess_executor
from dagster_celery import celery_executor
from platform_shared import get_settings
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from ..connectors.base import BaseConnector, ConnectorError
from ..connectors.runtime import create_connector, execute_sync, persist_schema
from ..connectors.storage import LocalRawObjectStore
from ..database.engine import SessionFactory
from ..database.engine import engine as database_engine
from ..models.audit import OutboxEvent
from ..models.connector import Connector, DataSource
from ..models.ingestion import IngestionBatch, IngestionRun, RawObjectManifest
from ..models.pipeline import (
    PipelineDeadLetter,
    PipelineRun,
    PipelineRunMetric,
    PipelineTask,
    PipelineTaskAttempt,
    PipelineTaskLog,
    PipelineVersion,
)
from ..models.processing import ProcessingRun, QuarantineRecord
from ..processing.contracts import QualityRule, TransformationContract
from ..processing.runtime import process_records
from ..storage.manifests import verify_manifest_ids
from .dagster_adapter import (
    TaskHandler,
    build_dagster_job,
    execute_reconstructable_dagster_job,
    get_persisted_dagster_status,
    request_dagster_run_cancellation,
)
from .shared_io import core_s3_json_io_manager


def _reconstruct_dagster_job(run_id: str) -> JobDefinition:
    parsed_run_id = UUID(run_id)
    definition = asyncio.run(_load_pipeline_definition(parsed_run_id))
    settings = get_settings()
    if settings.orchestration_execution_mode == "distributed":
        executor_def = celery_executor.configured(
            {
                "broker": settings.resolved_redis_url,
                "backend": settings.resolved_redis_url,
                "retries": {"disabled": {}},
            }
        )
        resource_defs = {"io_manager": core_s3_json_io_manager}
    else:
        executor_def = multiprocess_executor.configured(
            {"max_concurrent": settings.orchestration_max_parallel_tasks}
        )
        resource_defs = None
    return build_dagster_job(
        definition,
        _create_task_handler(parsed_run_id),
        job_name=f"pipeline_{parsed_run_id.hex}",
        executor_def=executor_def,
        resource_defs=resource_defs,
    )


async def _load_pipeline_definition(run_id: UUID) -> dict[str, object]:
    query_engine = create_async_engine(database_engine.url, poolclass=NullPool)
    session_factory = async_sessionmaker(query_engine, expire_on_commit=False)
    try:
        async with session_factory() as session:
            run = await session.get(PipelineRun, run_id)
            if run is None:
                raise RuntimeError("Pipeline run is unavailable during Dagster reconstruction.")
            if run.status != "running":
                raise RuntimeError(
                    "Pipeline run is no longer active during Dagster reconstruction."
                )
            version = await session.get(PipelineVersion, run.pipeline_version_id)
            if version is None or version.workspace_id != run.workspace_id:
                raise RuntimeError("Pipeline version is unavailable during Dagster reconstruction.")
            return version.definition
    finally:
        await query_engine.dispose()


def _create_task_handler(run_id: UUID) -> TaskHandler:
    def handler(
        task_type: str,
        config: Mapping[str, object],
        inputs: Mapping[str, object],
    ) -> Mapping[str, object]:
        return asyncio.run(_execute_task(run_id, task_type, config, inputs))

    return handler


def _execute_multiprocess_pipeline_run(run_id: UUID) -> Mapping[str, object]:
    reconstructable_job = build_reconstructable_job(
        __name__,
        "_reconstruct_dagster_job",
        reconstructable_args=(str(run_id),),
        reconstructor_working_directory=str(Path(__file__).resolve().parents[2]),
    )
    return execute_reconstructable_dagster_job(reconstructable_job, run_id=str(run_id))


async def execute_pipeline_run(run_id: UUID, worker_id: str | None = None) -> None:
    async with SessionFactory() as session:
        started_at = datetime.now(UTC)
        claim = await session.execute(
            update(PipelineRun)
            .where(PipelineRun.id == run_id, PipelineRun.status == "queued")
            .values(status="starting", started_at=started_at)
            .returning(PipelineRun.id)
        )
        claimed_id = claim.scalar_one_or_none()
        if claimed_id is None:
            await session.rollback()
            return
        run = await session.get(PipelineRun, run_id)
        if run is None:
            await session.rollback()
            return
        version = await session.get(PipelineVersion, run.pipeline_version_id)
        if version is None or version.workspace_id != run.workspace_id:
            run.status = "failed"
            run.error_code = "PIPELINE_VERSION_UNAVAILABLE"
            run.error_summary = "The selected pipeline version is unavailable."
            completed_at = datetime.now(UTC)
            run.completed_at = completed_at
            await _finalize_dead_letter_retry(session, run)
            session.add(
                OutboxEvent(
                    workspace_id=run.workspace_id,
                    event_type="pipeline.run_failed",
                    aggregate_type="pipeline_run",
                    aggregate_id=run.id,
                    payload={
                        "run_id": str(run.id),
                        "pipeline_id": str(run.pipeline_id),
                        "error_code": run.error_code,
                    },
                    status="pending",
                    attempt_count=0,
                    available_at=completed_at,
                )
            )
            await session.commit()
            return
        definition = version.definition
        nodes_value = definition.get("nodes", [])
        if not isinstance(nodes_value, list):
            run.status = "failed"
            run.error_code = "INVALID_PIPELINE_DEFINITION"
            run.error_summary = "The stored pipeline definition is invalid."
            run.completed_at = datetime.now(UTC)
            await _finalize_dead_letter_retry(session, run)
            await session.commit()
            return
        raw_nodes = cast(list[object], nodes_value)
        nodes = [
            cast(Mapping[str, object], node) for node in raw_nodes if isinstance(node, Mapping)
        ]
        tasks = {
            str(node["id"]): PipelineTask(
                workspace_id=run.workspace_id,
                pipeline_run_id=run.id,
                node_id=str(node["id"]),
                task_type=str(node["type"]),
                status="queued",
                attempt_number=1,
                records_processed=0,
                metadata_={},
            )
            for node in nodes
        }
        session.add_all(tasks.values())
        await session.flush()
        session.add_all(
            [
                PipelineTaskAttempt(
                    workspace_id=run.workspace_id,
                    pipeline_task_id=task.id,
                    attempt_number=1,
                    worker_id=worker_id,
                    status="queued",
                )
                for task in tasks.values()
            ]
        )
        run.status = "running"
        run.started_at = started_at
        run.metadata_ = {
            **run.metadata_,
            "task_count": len(tasks),
            "dagster": {
                "job_name": f"pipeline_{run_id.hex}",
                "run_id": str(run_id),
                "status": "STARTING",
            },
        }
        await session.commit()

    try:
        dagster_outputs = await _execute_with_timeout(run_id, max(1, run.timeout_seconds))
    except Exception as exc:
        dagster_status = await asyncio.to_thread(get_persisted_dagster_status, str(run_id))
        async with SessionFactory() as session:
            run = await session.scalar(
                select(PipelineRun).where(PipelineRun.id == run_id).with_for_update()
            )
            if run is not None and run.status in {"starting", "running"}:
                run.metadata_ = {
                    **run.metadata_,
                    "dagster": {
                        "job_name": f"pipeline_{run_id.hex}",
                        "run_id": str(run_id),
                        "status": dagster_status or "NOT_FOUND",
                    },
                }
                timed_out = run.metadata_.get("timeout_requested") is True
                cancellation_requested = run.metadata_.get("cancel_requested") is True
                cancelled = cancellation_requested and not timed_out
                run.status = "timed_out" if timed_out else "cancelled" if cancelled else "failed"
                run.error_code = (
                    "RUN_EXECUTION_TIMEOUT"
                    if timed_out
                    else "CANCELLED"
                    if cancelled
                    else (
                        "RUN_EXECUTION_TIMEOUT"
                        if isinstance(exc, TimeoutError)
                        else "TASK_EXECUTION_FAILED"
                    )
                )
                run.error_summary = (
                    "The run exceeded its configured timeout and stopped cooperatively."
                    if timed_out
                    else "Cancellation was confirmed after the active task returned."
                    if cancelled
                    else _safe_error(exc)
                )
                completed_at = datetime.now(UTC)
                run.completed_at = completed_at
                active_tasks = await _finalize_active_tasks(
                    session,
                    run,
                    cancelled=cancelled,
                    completed_at=completed_at,
                )
                failed = next(
                    (task for task in active_tasks if task.status == "failed"),
                    None,
                )
                if not cancelled:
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
                                pipeline_task_id=failed.id if failed is not None else None,
                                source="run",
                                status="pending",
                                error_code=run.error_code or "TASK_EXECUTION_FAILED",
                                error_summary=run.error_summary or "Pipeline execution failed.",
                                retry_count=0,
                                metadata_={"worker_id": worker_id},
                            )
                        )
                        session.add(
                            PipelineTaskLog(
                                workspace_id=run.workspace_id,
                                pipeline_run_id=run.id,
                                pipeline_task_id=failed.id if failed is not None else None,
                                level="error",
                                message="Pipeline execution moved to the dead-letter queue.",
                                metadata_={
                                    "error_code": run.error_code,
                                    "error_summary": run.error_summary,
                                },
                            )
                        )
                await _finalize_dead_letter_retry(session, run)
                await session.commit()
                await _persist_run_metrics(session, run)
        raise
    async with SessionFactory() as session:
        run = await session.get(PipelineRun, run_id)
        if run is not None and run.status == "running":
            cancelled = run.metadata_.get("cancel_requested") is True
            run.status = "cancelled" if cancelled else "succeeded"
            completed_at = datetime.now(UTC)
            run.completed_at = completed_at
            if cancelled:
                run.error_code = "CANCELLED"
                run.error_summary = "Cancellation was confirmed after the active task returned."
                await _finalize_active_tasks(
                    session,
                    run,
                    cancelled=True,
                    completed_at=completed_at,
                )
            if run.started_at is not None:
                run.duration_ms = int((completed_at - run.started_at).total_seconds() * 1000)
            task_rows = (
                await session.scalars(
                    select(PipelineTask).where(PipelineTask.pipeline_run_id == run_id)
                )
            ).all()
            run.records_extracted = sum(
                value
                for task in task_rows
                if isinstance((value := task.metadata_.get("records_extracted")), int)
            )
            run.records_processed = run.records_extracted
            dagster_run_id = dagster_outputs.get("_dagster_run_id")
            run.metadata_ = {
                **run.metadata_,
                "dagster": {
                    "job_name": f"pipeline_{run_id.hex}",
                    "run_id": str(dagster_run_id) if dagster_run_id else None,
                    "status": dagster_outputs.get("_dagster_run_status"),
                },
            }
            run.duration_ms = (
                int((completed_at - started_at).total_seconds() * 1000)
                if (started_at := run.started_at) is not None
                else 0
            )
            if cancelled:
                session.add(
                    PipelineTaskLog(
                        workspace_id=run.workspace_id,
                        pipeline_run_id=run.id,
                        level="info",
                        message="Pipeline run was cancelled cooperatively.",
                        metadata_={"dagster_status": dagster_outputs.get("_dagster_run_status")},
                    )
                )
            session.add(
                OutboxEvent(
                    workspace_id=run.workspace_id,
                    event_type="pipeline.run_cancelled" if cancelled else "pipeline.run_succeeded",
                    aggregate_type="pipeline_run",
                    aggregate_id=run.id,
                    payload={
                        "run_id": str(run.id),
                        "pipeline_id": str(run.pipeline_id),
                        "duration_ms": run.duration_ms,
                    },
                    status="pending",
                    attempt_count=0,
                    available_at=completed_at,
                )
            )
            await _finalize_dead_letter_retry(session, run)
            await session.commit()
            await _persist_run_metrics(session, run)


async def _finalize_active_tasks(
    session: AsyncSession,
    run: PipelineRun,
    *,
    cancelled: bool,
    completed_at: datetime,
) -> list[PipelineTask]:
    tasks = list(
        (
            await session.scalars(
                select(PipelineTask).where(
                    PipelineTask.pipeline_run_id == run.id,
                    PipelineTask.status.in_(("queued", "running")),
                )
            )
        ).all()
    )
    for task in tasks:
        task.status = "cancelled" if cancelled else "failed"
        task.error_code = run.error_code
        task.error_summary = run.error_summary
        task.completed_at = completed_at
        if task.started_at is not None:
            task.duration_ms = max(
                0,
                int((completed_at - task.started_at).total_seconds() * 1000),
            )
        attempts = (
            await session.scalars(
                select(PipelineTaskAttempt).where(
                    PipelineTaskAttempt.pipeline_task_id == task.id,
                    PipelineTaskAttempt.status.in_(("queued", "running")),
                )
            )
        ).all()
        for attempt in attempts:
            attempt.status = task.status
            attempt.error_code = run.error_code
            attempt.error_summary = run.error_summary
            attempt.completed_at = completed_at
            if attempt.started_at is not None:
                attempt.duration_ms = max(
                    0,
                    int((completed_at - attempt.started_at).total_seconds() * 1000),
                )
    return tasks


async def _execute_with_timeout(run_id: UUID, timeout_seconds: int) -> Mapping[str, object]:
    execution = asyncio.create_task(asyncio.to_thread(_execute_multiprocess_pipeline_run, run_id))
    done, _ = await asyncio.wait({execution}, timeout=timeout_seconds)
    if execution in done:
        return await execution
    await _request_pipeline_run_cancellation(run_id, timed_out=True)
    try:
        await execution
    except Exception as execution_error:
        raise TimeoutError("Pipeline execution exceeded its configured timeout.") from (
            execution_error
        )
    raise TimeoutError("Pipeline execution exceeded its configured timeout.")


async def _request_pipeline_run_cancellation(run_id: UUID, *, timed_out: bool) -> None:
    async with SessionFactory() as session:
        run = await session.get(PipelineRun, run_id)
        if run is None or run.status != "running":
            raise RuntimeError("Pipeline run is no longer active.")
        run.metadata_ = {
            **run.metadata_,
            "cancel_requested": True,
            "timeout_requested": timed_out,
        }
        await session.commit()


async def _finalize_dead_letter_retry(session: AsyncSession, run: PipelineRun) -> None:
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
        dead_letter.resolved_at = datetime.now(UTC)
    else:
        dead_letter.status = "pending"
        dead_letter.resolved_at = None
        if run.error_code is not None:
            dead_letter.error_code = run.error_code
        if run.error_summary is not None:
            dead_letter.error_summary = run.error_summary


async def _execute_task(
    run_id: UUID,
    task_type: str,
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> Mapping[str, object]:
    async with SessionFactory() as session:
        run = await session.get(PipelineRun, run_id)
        if run is None or run.status != "running":
            raise RuntimeError("Pipeline run is no longer active.")
        if run.metadata_.get("cancel_requested") is True:
            if run.metadata_.get("timeout_requested") is not True:
                request_dagster_run_cancellation(str(run_id))
            raise RuntimeError("Pipeline cancellation was requested.")
        node_id = _node_id_for_config(config)
        task = await session.scalar(
            select(PipelineTask).where(
                PipelineTask.pipeline_run_id == run_id,
                PipelineTask.workspace_id == run.workspace_id,
                PipelineTask.node_id == node_id,
            )
        )
        if task is None:
            raise RuntimeError("Pipeline task record is unavailable.")
        attempt = await session.scalar(
            select(PipelineTaskAttempt).where(
                PipelineTaskAttempt.pipeline_task_id == task.id,
                PipelineTaskAttempt.attempt_number == 1,
            )
        )
        if attempt is None:
            raise RuntimeError("Pipeline task attempt record is unavailable.")
        if _should_skip_task(task_type, config, inputs):
            completed_at = datetime.now(UTC)
            task.status = "skipped"
            task.completed_at = completed_at
            task.metadata_ = {"skipped": True}
            attempt.status = "skipped"
            attempt.completed_at = completed_at
            await session.commit()
            return {"_core_skipped": True}
        task.status = "running"
        started_at = datetime.now(UTC)
        task.started_at = started_at
        attempt.status = "running"
        attempt.started_at = started_at
        attempt.heartbeat_at = started_at
        await session.commit()

        retry_attempts = max(
            1,
            min(getattr(run, "max_attempts", 1), 10),
        )
        retry_backoff_seconds = get_settings().orchestration_retry_backoff_seconds
        timeout_seconds = max(
            1,
            min(getattr(run, "timeout_seconds", 300), 86400),
        )
        last_error: Exception | None = None
        output: Mapping[str, object] = {}
        operation_succeeded = False
        current_attempt = attempt
        for attempt_number in range(1, retry_attempts + 1):
            if attempt_number > 1:
                retry_started = datetime.now(UTC)
                retry_attempt = PipelineTaskAttempt(
                    workspace_id=run.workspace_id,
                    pipeline_task_id=task.id,
                    attempt_number=attempt_number,
                    worker_id=attempt.worker_id,
                    status="running",
                    started_at=retry_started,
                    heartbeat_at=retry_started,
                )
                session.add(retry_attempt)
                task.attempt_number = attempt_number
                await session.flush()
                await session.commit()
                current_attempt = retry_attempt
            else:
                current_attempt = attempt
            try:
                output = await asyncio.wait_for(
                    _execute_task_operation(
                        session,
                        run,
                        task_type,
                        node_id,
                        config,
                        inputs,
                    ),
                    timeout=timeout_seconds,
                )
                await session.refresh(run)
                if run.metadata_.get("cancel_requested") is True:
                    raise RuntimeError("Pipeline cancellation was requested.")
                operation_succeeded = True
                break
            except TimeoutError as exc:
                last_error = exc
            except Exception as exc:
                last_error = exc
            await session.rollback()
            await session.refresh(run)
            await session.refresh(task)
            await session.refresh(current_attempt)
            if run.metadata_.get("cancel_requested") is True:
                if run.metadata_.get("timeout_requested") is not True:
                    request_dagster_run_cancellation(str(run_id))
                break
            if attempt_number >= retry_attempts:
                break
            retry_completed = datetime.now(UTC)
            current_attempt.status = "failed"
            current_attempt.error_code = "RETRYABLE_TASK_FAILURE"
            current_attempt.error_summary = _safe_error(last_error or RuntimeError("Task failed"))
            current_attempt.completed_at = retry_completed
            if current_attempt.started_at is not None:
                current_attempt.duration_ms = int(
                    (retry_completed - current_attempt.started_at).total_seconds() * 1000
                )
            session.add(
                PipelineTaskLog(
                    workspace_id=run.workspace_id,
                    pipeline_run_id=run.id,
                    pipeline_task_id=task.id,
                    level="warning",
                    message=f"Task attempt {attempt_number} failed; retrying.",
                    metadata_={
                        "attempt": attempt_number,
                        "error": current_attempt.error_summary,
                    },
                )
            )
            await session.commit()
            await asyncio.sleep(min(300, retry_backoff_seconds * (2 ** (attempt_number - 1))))
            await session.refresh(run)
            if run.metadata_.get("cancel_requested") is True:
                last_error = RuntimeError("Pipeline cancellation was requested.")
                break
        if not operation_succeeded:
            exc = last_error or RuntimeError("Task execution failed.")
            cancelled = run.metadata_.get("cancel_requested") is True
            task.status = "cancelled" if cancelled else "failed"
            task.error_code = "CANCELLED" if cancelled else _task_error_code(exc)
            task.error_summary = (
                "Cancellation was confirmed after the active task returned."
                if cancelled
                else _safe_error(exc)
            )
            completed_at = datetime.now(UTC)
            task.completed_at = completed_at
            task.duration_ms = int((completed_at - started_at).total_seconds() * 1000)
            current_attempt.status = "cancelled" if cancelled else "failed"
            current_attempt.error_code = task.error_code
            current_attempt.error_summary = task.error_summary
            current_attempt.completed_at = completed_at
            attempt_started_at = current_attempt.started_at
            current_attempt.duration_ms = (
                int((completed_at - attempt_started_at).total_seconds() * 1000)
                if attempt_started_at is not None
                else 0
            )
            await session.commit()
            raise exc

        task.status = "succeeded"
        completed_at = datetime.now(UTC)
        task.completed_at = completed_at
        task.duration_ms = int((completed_at - started_at).total_seconds() * 1000)
        current_attempt.status = "succeeded"
        current_attempt.completed_at = completed_at
        attempt_started_at = current_attempt.started_at
        current_attempt.duration_ms = (
            int((completed_at - attempt_started_at).total_seconds() * 1000)
            if attempt_started_at is not None
            else 0
        )
        task.metadata_ = dict(output)
        count = output.get("records_extracted", 0)
        task.records_processed = count if isinstance(count, int) else 0
        await session.commit()
        return output


async def _execute_task_operation(
    session: AsyncSession,
    run: PipelineRun,
    task_type: str,
    node_id: str,
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> Mapping[str, object]:
    if task_type in {"control.start", "control.end", "control.join"}:
        return {"completed": True}
    if task_type == "control.delay":
        seconds = config.get("seconds")
        if not isinstance(seconds, (int, float)) or isinstance(seconds, bool):
            raise RuntimeError("The delay duration is invalid.")
        deadline = asyncio.get_running_loop().time() + float(seconds)
        while (remaining := deadline - asyncio.get_running_loop().time()) > 0:
            await asyncio.sleep(min(0.1, remaining))
            await session.refresh(run)
            if run.metadata_.get("cancel_requested") is True:
                raise RuntimeError("Pipeline cancellation was requested.")
        return {"delayed_seconds": float(seconds)}
    if task_type == "control.condition":
        return {"condition": _evaluate_condition(config, inputs)}
    if task_type == "source.extract":
        return await _extract_source(session, run, config)
    if task_type == "source.test_connection":
        return await _test_source_connection(session, run, config)
    if task_type == "source.discover_schema":
        return await _discover_source_schema(session, run, config)
    if task_type in {"storage.verify_manifest", "storage.verify_checksum"}:
        return await _verify_manifest(session, run.workspace_id, config, inputs)
    if task_type == "storage.inspect_object":
        return await _inspect_objects(session, run.workspace_id, config, inputs)
    if task_type in {"transform.map", "transform.filter", "quality.validate"}:
        return await _process_quality_task(
            session,
            run,
            task_type,
            config,
            inputs,
        )
    if task_type == "control.fail":
        message = config.get("message", "The pipeline was failed by a control.fail task.")
        raise RuntimeError(
            message if isinstance(message, str) else "Pipeline failed by control.fail."
        )
    if task_type == "event.emit":
        event_type = config.get("event_type")
        payload = config.get("payload", {})
        if not isinstance(event_type, str) or not isinstance(payload, Mapping):
            raise RuntimeError("The event task configuration is invalid.")
        event_payload = cast(Mapping[str, object], payload)
        event = OutboxEvent(
            workspace_id=run.workspace_id,
            event_type=event_type,
            aggregate_type="pipeline_run",
            aggregate_id=run.id,
            payload={
                "run_id": str(run.id),
                "task_id": node_id,
                "correlation_id": run.correlation_id,
                "data": dict(event_payload),
            },
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
        session.add(event)
        await session.flush()
        return {"event_id": str(event.id), "event_type": event_type}
    raise RuntimeError(f"Task type '{task_type}' is not executable.")


async def _extract_source(
    session: AsyncSession,
    pipeline_run: PipelineRun,
    config: Mapping[str, object],
) -> Mapping[str, object]:
    source, adapter = await _load_source_adapter(session, pipeline_run.workspace_id, config)
    mode = str(config.get("sync_mode", "full_refresh"))
    if mode not in {"full_refresh", "incremental"}:
        raise RuntimeError("Source extraction mode is unsupported.")
    ingestion_run = IngestionRun(
        workspace_id=pipeline_run.workspace_id,
        data_source_id=source.id,
        trigger_type="pipeline",
        mode=mode,
        status="queued",
        checkpoint_snapshot={},
    )
    session.add(ingestion_run)
    await session.commit()
    ingestion_run = await execute_sync(
        session,
        pipeline_run.workspace_id,
        source,
        adapter,
        ingestion_run,
        limit=None,
        batch_size=500,
    )
    if ingestion_run.status != "succeeded":
        raise RuntimeError(ingestion_run.error_summary or "Source extraction failed.")
    manifests = (
        await session.scalars(
            select(RawObjectManifest).where(
                RawObjectManifest.workspace_id == pipeline_run.workspace_id,
                RawObjectManifest.data_source_id == source.id,
                RawObjectManifest.ingestion_run_id == ingestion_run.id,
            )
        )
    ).all()
    return {
        "ingestion_run_id": str(ingestion_run.id),
        "manifest_ids": [str(manifest.id) for manifest in manifests],
        "records_extracted": ingestion_run.records_extracted,
    }


async def _test_source_connection(
    session: AsyncSession,
    pipeline_run: PipelineRun,
    config: Mapping[str, object],
) -> Mapping[str, object]:
    source, adapter = await _load_source_adapter(session, pipeline_run.workspace_id, config)
    source.last_connection_test_at = datetime.now(UTC)
    try:
        result = await adapter.test_connection()
    except ConnectorError:
        source.status = "error"
        await session.commit()
        raise
    if source.status == "draft":
        source.status = "active"
    await session.commit()
    return {"success": True, "sample_count": len(result.records)}


async def _discover_source_schema(
    session: AsyncSession,
    pipeline_run: PipelineRun,
    config: Mapping[str, object],
) -> Mapping[str, object]:
    source, adapter = await _load_source_adapter(session, pipeline_run.workspace_id, config)
    definitions = await adapter.discover()
    streams = await persist_schema(
        session, pipeline_run.workspace_id, source, definitions, commit=False
    )
    await session.commit()
    return {
        "stream_names": [str(stream["name"]) for stream in streams],
        "stream_count": len(streams),
    }


async def _load_source_adapter(
    session: AsyncSession,
    workspace_id: UUID,
    config: Mapping[str, object],
) -> tuple[DataSource, BaseConnector[Any]]:
    source_id_value = config.get("source_id")
    try:
        source_id = UUID(str(source_id_value))
    except ValueError as exc:
        raise RuntimeError("Source operation node has an invalid source id.") from exc
    source = await session.scalar(
        select(DataSource).where(
            DataSource.id == source_id,
            DataSource.workspace_id == workspace_id,
            DataSource.deleted_at.is_(None),
        )
    )
    if source is None:
        raise RuntimeError("Source operation node references an unavailable source.")
    connector = await session.scalar(select(Connector).where(Connector.id == source.connector_id))
    if connector is None:
        raise RuntimeError("Source connector is unavailable.")
    try:
        adapter = await create_connector(session, workspace_id, source, connector)
    except ConnectorError as exc:
        raise RuntimeError(exc.message) from exc
    return source, adapter


async def _verify_manifest(
    session: AsyncSession,
    workspace_id: UUID,
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> Mapping[str, object]:
    return await verify_manifest_ids(session, workspace_id, _manifest_ids(config, inputs))


async def _inspect_objects(
    session: AsyncSession,
    workspace_id: UUID,
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> Mapping[str, object]:
    manifest_ids = _manifest_ids(config, inputs)
    await _verify_manifest(session, workspace_id, {"manifest_ids": manifest_ids}, {})
    parsed_ids = [UUID(value) for value in manifest_ids]
    manifests = (
        await session.scalars(
            select(RawObjectManifest).where(
                RawObjectManifest.workspace_id == workspace_id,
                RawObjectManifest.id.in_(parsed_ids),
            )
        )
    ).all()
    return {
        "objects": [
            {
                "manifest_id": str(manifest.id),
                "content_type": manifest.content_type,
                "byte_size": manifest.byte_size,
                "checksum_sha256": manifest.checksum_sha256,
                "storage_backend": manifest.storage_backend,
            }
            for manifest in manifests
        ]
    }


def _manifest_ids(config: Mapping[str, object], inputs: Mapping[str, object]) -> list[str]:
    raw_manifest_ids: list[str] = []
    configured_ids = config.get("manifest_ids")
    if isinstance(configured_ids, list):
        for item in cast(list[object], configured_ids):
            if not isinstance(item, str):
                raise RuntimeError("A manifest reference is invalid.")
            raw_manifest_ids.append(item)
    else:
        for output in inputs.values():
            if not isinstance(output, Mapping):
                continue
            output_mapping = cast(Mapping[str, object], output)
            upstream_ids = output_mapping.get("manifest_ids")
            if not isinstance(upstream_ids, list):
                continue
            for item in cast(list[object], upstream_ids):
                if not isinstance(item, str):
                    raise RuntimeError("A manifest reference is invalid.")
                raw_manifest_ids.append(item)
    if not raw_manifest_ids:
        raise RuntimeError("No manifest references were provided to verify.")
    return raw_manifest_ids


async def _process_quality_task(
    session: AsyncSession,
    pipeline_run: PipelineRun,
    task_type: str,
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> Mapping[str, object]:
    manifest_ids = _manifest_ids(config, inputs)
    records: list[dict[str, object]] = []
    parsed_ids: list[UUID] = []
    for raw_id in manifest_ids:
        try:
            parsed_ids.append(UUID(raw_id))
        except ValueError as exc:
            raise RuntimeError("A processing manifest reference is invalid.") from exc
    manifests = (
        await session.scalars(
            select(RawObjectManifest).where(
                RawObjectManifest.workspace_id == pipeline_run.workspace_id,
                RawObjectManifest.id.in_(parsed_ids),
            )
        )
    ).all()
    if len(manifests) != len(set(parsed_ids)):
        raise RuntimeError("A processing manifest is unavailable in this workspace.")
    for manifest in manifests:
        batches = (
            await session.scalars(
                select(IngestionBatch).where(
                    IngestionBatch.workspace_id == pipeline_run.workspace_id,
                    IngestionBatch.raw_manifest_id == manifest.id,
                )
            )
        ).all()
        for batch in batches:
            records.extend(batch.payload)
    operations = config.get("operations", [])
    raw_rules = config.get("rules", [])
    if task_type == "transform.map" and not isinstance(operations, list):
        raise RuntimeError("The transform contract is invalid.")
    if task_type == "quality.validate" and not isinstance(raw_rules, list):
        raise RuntimeError("The quality contract is invalid.")
    try:
        contract = TransformationContract(
            operations=cast(list[dict[str, object]], operations)
            if isinstance(operations, list)
            else []
        )
        raw_rule_list = cast(list[object], raw_rules) if isinstance(raw_rules, list) else []
        rules = [
            QualityRule.model_validate(cast(Mapping[str, object], raw_rule))
            for raw_rule in raw_rule_list
            if isinstance(raw_rule, Mapping)
        ]
        if isinstance(raw_rules, list) and len(rules) != len(raw_rule_list):
            raise ValueError("A quality rule is invalid.")
    except ValueError as exc:
        raise RuntimeError(f"The processing contract is invalid: {exc}") from exc

    result = process_records(records, contract=contract, rules=rules)
    run = ProcessingRun(
        workspace_id=pipeline_run.workspace_id,
        pipeline_run_id=pipeline_run.id,
        name=f"Pipeline processing {pipeline_run.id}",
        status="completed",
        transform_contract={
            "schema_version": 1,
            "operations": contract.operations,
        },
        quality_rules=[rule.model_dump(mode="json") for rule in rules],
        input_record_count=len(records),
        valid_record_count=result.valid_record_count,
        quarantine_record_count=result.quarantined_record_count,
        output_checksum=result.output_checksum,
        quality_errors=result.quality_errors,
        completed_at=datetime.now(UTC),
    )
    session.add(run)
    await session.flush()
    valid_bytes = json.dumps(
        result.valid_records,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    quarantine_bytes = json.dumps(
        result.quarantine_records,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    store = LocalRawObjectStore()
    valid_object = await store.put(
        f"processing/{pipeline_run.workspace_id}/{run.id}/valid.json",
        valid_bytes,
        "application/json",
    )
    quarantine_object = await store.put(
        f"processing/{pipeline_run.workspace_id}/{run.id}/quarantine.json",
        quarantine_bytes,
        "application/json",
    )
    run.output_uri = valid_object.object_key
    run.quarantine_uri = quarantine_object.object_key
    for quarantine_record in result.quarantine_records:
        quarantine = quarantine_record["_quarantine"]
        if not isinstance(quarantine, Mapping):
            continue
        quarantine_mapping = cast(Mapping[str, object], quarantine)
        failed_rules = quarantine_mapping.get("failed_rules")
        source_index = quarantine_mapping.get("source_record_index")
        session.add(
            QuarantineRecord(
                workspace_id=pipeline_run.workspace_id,
                processing_run_id=run.id,
                source_record_index=int(source_index) if isinstance(source_index, int) else 0,
                failed_rules=[str(value) for value in cast(list[object], failed_rules)]
                if isinstance(failed_rules, list)
                else [],
                record_payload={
                    key: value for key, value in quarantine_record.items() if key != "_quarantine"
                },
            )
        )
    await session.commit()
    return {
        "processing_run_id": str(run.id),
        "valid_record_count": result.valid_record_count,
        "quarantine_record_count": result.quarantined_record_count,
        "output_uri": valid_object.object_key,
        "quarantine_uri": quarantine_object.object_key,
        "output_checksum": result.output_checksum,
    }


async def _persist_run_metrics(
    session: AsyncSession,
    run: PipelineRun,
) -> None:
    tasks = (
        await session.scalars(select(PipelineTask).where(PipelineTask.pipeline_run_id == run.id))
    ).all()
    attempts = (
        await session.scalars(
            select(PipelineTaskAttempt)
            .join(
                PipelineTask,
                PipelineTaskAttempt.pipeline_task_id == PipelineTask.id,
            )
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
    await session.commit()


def _node_id_for_config(config: Mapping[str, object]) -> str:
    node_id = config.get("_core_node_id")
    if not isinstance(node_id, str):
        raise RuntimeError("Execution task identity was not provided.")
    return node_id


def _should_skip_task(
    task_type: str,
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> bool:
    requirements = config.get("_core_branch_requirements", {})
    if not isinstance(requirements, Mapping):
        raise RuntimeError("Conditional branch requirements are invalid.")
    branch_requirements = cast(Mapping[str, object], requirements)
    for source, expected in branch_requirements.items():
        upstream = inputs.get(source)
        if not isinstance(upstream, Mapping):
            raise RuntimeError("A conditional branch result is unavailable.")
        upstream_mapping = cast(Mapping[str, object], upstream)
        if upstream_mapping.get("_core_skipped") is True:
            return True
        selected = upstream_mapping.get("condition")
        if not isinstance(selected, bool):
            raise RuntimeError("A conditional branch result is invalid.")
        if selected != (expected == "true"):
            return True

    skipped_inputs: list[bool] = []
    for output in inputs.values():
        if not isinstance(output, Mapping):
            skipped_inputs.append(False)
            continue
        output_mapping = cast(Mapping[str, object], output)
        skipped_inputs.append(output_mapping.get("_core_skipped") is True)
    if task_type in {"control.join", "control.end"}:
        return bool(skipped_inputs) and all(skipped_inputs)
    return any(skipped_inputs)


def _evaluate_condition(
    config: Mapping[str, object],
    inputs: Mapping[str, object],
) -> bool:
    operator = config.get("operator")
    left = _resolve_condition_operand(config.get("left"), inputs)
    right = config.get("right")
    if operator == "is_present":
        return left is not None
    if operator == "is_absent":
        return left is None
    if isinstance(operator, str) and operator in {"equals", "not_equals"}:
        equal = type(left) is type(right) and left == right
        return equal if operator == "equals" else not equal
    if isinstance(operator, str) and operator in {
        "greater_than",
        "greater_than_or_equal",
        "less_than",
        "less_than_or_equal",
    }:
        if (
            isinstance(left, (int, float))
            and not isinstance(left, bool)
            and isinstance(right, (int, float))
            and not isinstance(right, bool)
        ):
            if operator == "greater_than":
                return left > right
            if operator == "greater_than_or_equal":
                return left >= right
            if operator == "less_than":
                return left < right
            return left <= right
        if isinstance(left, str) and isinstance(right, str):
            if operator == "greater_than":
                return left > right
            if operator == "greater_than_or_equal":
                return left >= right
            if operator == "less_than":
                return left < right
            return left <= right
        raise RuntimeError("Condition operands have incompatible types.")
    if operator == "contains":
        if isinstance(left, str) and isinstance(right, str):
            return right in left
        if isinstance(left, list):
            left_values = cast(list[object], left)
            return any(type(item) is type(right) and item == right for item in left_values)
        raise RuntimeError("Condition operands are incompatible with 'contains'.")
    raise RuntimeError("Condition operator is unsupported.")


def _resolve_condition_operand(
    operand: object,
    inputs: Mapping[str, object],
) -> object:
    if not isinstance(operand, Mapping):
        if operand is None or isinstance(operand, (str, int, float, bool)):
            return operand
        raise RuntimeError("Condition operand is invalid.")
    reference = cast(Mapping[str, object], operand)
    source, output_name = reference.get("from_task"), reference.get("output")
    if not isinstance(source, str) or not isinstance(output_name, str):
        raise RuntimeError("Condition output reference is invalid.")
    output = inputs.get(source)
    if not isinstance(output, Mapping) or output_name not in output:
        raise RuntimeError("Condition output reference could not be resolved.")
    output_mapping = cast(Mapping[str, object], output)
    return output_mapping[output_name]


def _safe_error(exc: Exception) -> str:
    if isinstance(exc, ConnectorError):
        return str(exc)[:500]
    return "Task execution failed. Review the sanitized task logs."


def _task_error_code(exc: Exception) -> str:
    if isinstance(exc, ConnectorError):
        return exc.code[:64]
    if isinstance(exc, TimeoutError):
        return "TASK_EXECUTION_TIMEOUT"
    return "TASK_EXECUTION_FAILED"
