import asyncio
import json
import logging
import math
import re
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal, cast
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from platform_shared import get_settings
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.auth import Principal, require_platform_admin
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.catalog import DatasetFieldClassification
from ....models.connector import DataSource
from ....models.core import User
from ....models.dataset import Dataset
from ....models.ingestion import IngestionRun, SchemaChangeEvent
from ....models.monitoring import MonitoringAction, MonitoringIncident
from ....models.notification import NotificationAlert
from ....models.pipeline import Pipeline, PipelineRun, PipelineRunMetric
from ....models.processing import ProcessingRun
from ....models.storage import StorageConnection, StorageObject
from ....monitoring.backends import (
    MonitoringBackends,
    MonitoringBackendUnavailable,
    is_json_object,
)

logger = logging.getLogger("platform_api.monitoring.api")
router = APIRouter(tags=["monitoring"])
_RANGE_HOURS = {"1h": 1, "6h": 6, "24h": 24, "7d": 168}
_CORRELATION_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")
_PLATFORM_SLO_AVAILABILITY = 0.999
_PLATFORM_SLO_P95_SECONDS = 1.0
_WORKSPACE_ALERT_HISTORY_DAYS = 30


class AlertActionRequest(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class AlertSilenceRequest(AlertActionRequest):
    duration_minutes: int = Field(default=60, ge=1, le=1440)


def _http_backend_error(exc: MonitoringBackendUnavailable) -> HTTPException:
    logger.error("Monitoring query failed for backend %s", exc.backend)
    return HTTPException(
        status_code=503,
        detail=f"{exc.backend} monitoring backend is unavailable",
    )


def _range_start(period: str) -> datetime:
    return datetime.now(UTC) - timedelta(hours=_RANGE_HOURS[period])


def _scalar_value(result: Mapping[str, object]) -> float | None:
    value = result.get("value")
    if not isinstance(value, list):
        return None
    sample = cast(list[object], value)
    if len(sample) != 2 or not isinstance(sample[1], str):
        return None
    try:
        parsed = float(sample[1])
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def _prometheus_service_rows(
    results: Sequence[Mapping[str, object]],
) -> list[dict[str, object]]:
    services: list[dict[str, object]] = []
    for result in results:
        metric = result.get("metric")
        value = _scalar_value(result)
        if not is_json_object(metric) or value not in (0, 1):
            continue
        job = metric.get("job")
        instance = metric.get("instance")
        services.append(
            {
                "name": job if isinstance(job, str) else "unknown",
                "instance": instance if isinstance(instance, str) else None,
                "state": "up" if value == 1 else "down",
            }
        )
    return services


async def _workspace_actor_id(
    context: WorkspaceContext,
    session: AsyncSession,
) -> UUID | None:
    if context.membership:
        return context.membership.user_id
    if context.principal.principal_type != "user":
        return None
    user = await session.scalar(
        select(User).where(
            User.external_identity_id == context.principal.subject,
            User.identity_issuer == context.principal.issuer,
        )
    )
    return user.id if user else None


async def _platform_actor_id(
    principal: Principal,
    session: AsyncSession,
) -> UUID | None:
    if principal.issuer is None:
        return None
    user = await session.scalar(
        select(User).where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
    )
    return user.id if user else None


def _audit_entry(
    *,
    workspace_id: UUID,
    actor_id: UUID | None,
    actor_type: str,
    action: str,
    resource_id: UUID,
    request_id: str,
    summary: str,
    metadata: dict[str, object],
) -> AuditLog:
    return AuditLog(
        workspace_id=workspace_id,
        actor_id=actor_id,
        actor_type=actor_type,
        action=action,
        resource_type="monitoring_alert",
        resource_id=resource_id,
        outcome="success",
        request_id=request_id,
        change_summary=summary,
        metadata_=metadata,
        created_at=datetime.now(UTC),
    )


@router.get("/workspaces/{workspace_id}/monitoring/summary")
async def workspace_summary(
    workspace_id: UUID,
    request: Request,
    period: Literal["1h", "6h", "24h", "7d"] = Query("24h"),
    context: WorkspaceContext = Depends(require_workspace_permission("monitoring.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    del context
    since = _range_start(period)
    observed_at = datetime.now(UTC)
    pipeline_status_rows = (
        await session.execute(
            select(PipelineRun.status, func.count())
            .where(
                PipelineRun.workspace_id == workspace_id,
                PipelineRun.created_at.between(since, observed_at),
            )
            .group_by(PipelineRun.status)
        )
    ).all()
    ingestion_status_rows = (
        await session.execute(
            select(IngestionRun.status, func.count())
            .where(
                IngestionRun.workspace_id == workspace_id,
                IngestionRun.created_at.between(since, observed_at),
            )
            .group_by(IngestionRun.status)
        )
    ).all()
    processing_status_rows = (
        await session.execute(
            select(ProcessingRun.status, func.count())
            .where(
                ProcessingRun.workspace_id == workspace_id,
                ProcessingRun.created_at.between(since, observed_at),
            )
            .group_by(ProcessingRun.status)
        )
    ).all()
    pipeline_metrics = (
        await session.execute(
            select(
                func.coalesce(func.sum(PipelineRunMetric.records_extracted), 0),
                func.coalesce(func.sum(PipelineRunMetric.records_processed), 0),
                func.coalesce(func.sum(PipelineRunMetric.records_failed), 0),
                func.avg(PipelineRunMetric.execution_ms),
                func.count(PipelineRunMetric.id),
            )
            .join(PipelineRun, PipelineRun.id == PipelineRunMetric.pipeline_run_id)
            .where(
                PipelineRunMetric.workspace_id == workspace_id,
                PipelineRun.workspace_id == workspace_id,
                PipelineRun.created_at.between(since, observed_at),
            )
        )
    ).one()
    ingestion_metrics = (
        await session.execute(
            select(
                func.coalesce(func.sum(IngestionRun.records_extracted), 0),
                func.coalesce(func.sum(IngestionRun.batches_written), 0),
                func.count().filter(
                    (IngestionRun.status == "succeeded")
                    | (IngestionRun.batches_written > 0)
                    | (IngestionRun.records_extracted > 0)
                ),
            ).where(
                IngestionRun.workspace_id == workspace_id,
                IngestionRun.created_at.between(since, observed_at),
            )
        )
    ).one()
    processing_metrics = (
        await session.execute(
            select(
                func.coalesce(func.sum(ProcessingRun.input_record_count), 0),
                func.coalesce(func.sum(ProcessingRun.valid_record_count), 0),
                func.coalesce(func.sum(ProcessingRun.quarantine_record_count), 0),
                func.count().filter(ProcessingRun.status == "completed"),
                func.coalesce(
                    func.sum(ProcessingRun.valid_record_count).filter(
                        ProcessingRun.status == "completed"
                    ),
                    0,
                ),
                func.coalesce(
                    func.sum(ProcessingRun.quarantine_record_count).filter(
                        ProcessingRun.status == "completed"
                    ),
                    0,
                ),
            ).where(
                ProcessingRun.workspace_id == workspace_id,
                ProcessingRun.created_at.between(since, observed_at),
            )
        )
    ).one()
    storage_metrics = (
        await session.execute(
            select(
                func.count(StorageObject.id),
                func.coalesce(func.sum(StorageObject.byte_size), 0),
            ).where(
                StorageObject.workspace_id == workspace_id,
                StorageObject.deleted_at.is_(None),
            )
        )
    ).one()
    dataset_count = int(
        (
            await session.execute(
                select(func.count())
                .select_from(Dataset)
                .where(Dataset.workspace_id == workspace_id)
            )
        ).scalar_one()
    )
    classification_count = int(
        (
            await session.execute(
                select(func.count())
                .select_from(DatasetFieldClassification)
                .where(DatasetFieldClassification.workspace_id == workspace_id)
            )
        ).scalar_one()
    )
    schema_change_count = int(
        (
            await session.execute(
                select(func.count())
                .select_from(SchemaChangeEvent)
                .where(
                    SchemaChangeEvent.workspace_id == workspace_id,
                    SchemaChangeEvent.created_at.between(since, observed_at),
                )
            )
        ).scalar_one()
    )
    pipeline_counts = {str(status): int(count) for status, count in pipeline_status_rows}
    ingestion_counts = {str(status): int(count) for status, count in ingestion_status_rows}
    processing_counts = {str(status): int(count) for status, count in processing_status_rows}
    pipeline_total = sum(pipeline_counts.values())
    completed_pipelines = sum(
        count
        for status, count in pipeline_counts.items()
        if status in {"succeeded", "failed", "cancelled"}
    )
    success_rate = (
        pipeline_counts.get("succeeded", 0) / completed_pipelines if completed_pipelines else None
    )
    return {
        "data": {
            "period": period,
            "observed_at": observed_at.isoformat(),
            "window_start": since.isoformat(),
            "source": "workspace_database_records",
            "pipeline": {
                "run_count": pipeline_total,
                "by_status": pipeline_counts,
                "success_rate": success_rate,
                "terminal_run_count": completed_pipelines,
                "runs_with_metrics": int(pipeline_metrics[4]),
                "records_extracted": int(pipeline_metrics[0]),
                "records_processed": int(pipeline_metrics[1]),
                "records_failed": int(pipeline_metrics[2]),
                "average_execution_ms": (
                    float(pipeline_metrics[3]) if pipeline_metrics[3] is not None else None
                ),
            },
            "ingestion": {
                "run_count": sum(ingestion_counts.values()),
                "by_status": ingestion_counts,
                "records_extracted": int(ingestion_metrics[0]),
                "batches_written": int(ingestion_metrics[1]),
                "runs_with_output_evidence": int(ingestion_metrics[2]),
            },
            "processing": {
                "run_count": sum(processing_counts.values()),
                "by_status": processing_counts,
                "input_records": int(processing_metrics[0]),
                "valid_records": int(processing_metrics[1]),
                "quarantined_records": int(processing_metrics[2]),
                "completed_output_runs": int(processing_metrics[3]),
                "completed_valid_records": int(processing_metrics[4]),
                "completed_quarantined_records": int(processing_metrics[5]),
            },
            "storage": {
                "catalogued_objects": int(storage_metrics[0]),
                "catalogued_bytes": int(storage_metrics[1]),
            },
            "catalog": {
                "datasets": dataset_count,
                "classified_fields": classification_count,
                "schema_changes": schema_change_count,
            },
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/monitoring/services")
async def workspace_services(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("monitoring.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    data_sources = (
        await session.execute(
            select(DataSource)
            .where(
                DataSource.workspace_id == workspace_id,
                DataSource.deleted_at.is_(None),
            )
            .order_by(DataSource.name)
        )
    ).scalars()
    storage_connections = (
        await session.execute(
            select(StorageConnection)
            .where(StorageConnection.workspace_id == workspace_id)
            .order_by(StorageConnection.name)
        )
    ).scalars()
    now = datetime.now(UTC)
    stale_after = timedelta(hours=1)

    def check_state(at: datetime | None) -> str:
        if at is None:
            return "not_checked"
        if at > now:
            return "invalid_timestamp"
        return "stale" if now - at > stale_after else "recent"

    services = [
        {
            "id": str(source.id),
            "name": source.name,
            "kind": "data_source",
            "lifecycle_status": source.status,
            "last_checked_at": (
                source.last_connection_test_at.isoformat()
                if source.last_connection_test_at
                else None
            ),
            "last_success_at": (
                source.last_successful_sync_at.isoformat()
                if source.last_successful_sync_at
                else None
            ),
            "check_state": check_state(source.last_connection_test_at),
            "health": (
                "recently_checked"
                if check_state(source.last_connection_test_at) == "recent"
                else "unknown"
            ),
        }
        for source in data_sources
    ]
    services.extend(
        {
            "id": str(connection.id),
            "name": connection.name,
            "kind": "storage_connection",
            "lifecycle_status": connection.status,
            "last_checked_at": (
                connection.last_tested_at.isoformat() if connection.last_tested_at else None
            ),
            "last_success_at": None,
            "check_state": check_state(connection.last_tested_at),
            "health": (
                connection.health_status
                if check_state(connection.last_tested_at) == "recent"
                else "unknown"
            ),
        }
        for connection in storage_connections
    )
    return {
        "data": {
            "observed_at": now.isoformat(),
            "stale_after_seconds": int(stale_after.total_seconds()),
            "services": services,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/monitoring/pipelines")
async def workspace_pipeline_monitoring(
    workspace_id: UUID,
    request: Request,
    period: Literal["1h", "6h", "24h", "7d"] = Query("24h"),
    limit: int = Query(100, ge=1, le=100),
    _context: WorkspaceContext = Depends(require_workspace_permission("monitoring.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    observed_at = datetime.now(UTC)
    since = observed_at - timedelta(hours=_RANGE_HOURS[period])
    rows = (
        await session.execute(
            select(PipelineRun, Pipeline.name, PipelineRunMetric)
            .join(Pipeline, Pipeline.id == PipelineRun.pipeline_id)
            .outerjoin(
                PipelineRunMetric,
                (PipelineRunMetric.pipeline_run_id == PipelineRun.id)
                & (PipelineRunMetric.workspace_id == workspace_id),
            )
            .where(
                PipelineRun.workspace_id == workspace_id,
                Pipeline.workspace_id == workspace_id,
                PipelineRun.created_at.between(since, observed_at),
            )
            .order_by(PipelineRun.created_at.desc(), PipelineRun.id.desc())
            .limit(limit)
        )
    ).all()
    return {
        "data": [
            {
                "id": str(run.id),
                "pipeline_id": str(run.pipeline_id),
                "pipeline_name": pipeline_name,
                "status": run.status,
                "trigger_type": run.trigger_type,
                "created_at": run.created_at.isoformat(),
                "started_at": run.started_at.isoformat() if run.started_at else None,
                "completed_at": run.completed_at.isoformat() if run.completed_at else None,
                "duration_ms": run.duration_ms,
                "records_extracted": run.records_extracted,
                "records_processed": run.records_processed,
                "records_failed": run.records_failed,
                "measured_records": (
                    {
                        "extracted": metric.records_extracted,
                        "processed": metric.records_processed,
                        "failed": metric.records_failed,
                    }
                    if metric is not None
                    else None
                ),
            }
            for run, pipeline_name, metric in rows
        ],
        "meta": {
            "period": period,
            "request_id": getattr(request.state, "correlation_id", "unknown"),
        },
    }


@router.get("/workspaces/{workspace_id}/monitoring/logs")
async def workspace_logs(
    workspace_id: UUID,
    request: Request,
    period: Literal["1h", "6h", "24h", "7d"] = Query("24h"),
    severity: Literal["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"] | None = None,
    correlation_id: str | None = Query(default=None, max_length=128),
    limit: int = Query(100, ge=1, le=100),
    _context: WorkspaceContext = Depends(require_workspace_permission("monitoring.read")),
) -> dict[str, object]:
    if correlation_id is not None and not _CORRELATION_PATTERN.fullmatch(correlation_id):
        raise HTTPException(status_code=422, detail="Invalid correlation ID filter")
    end = datetime.now(UTC)
    start = end - timedelta(hours=_RANGE_HOURS[period])
    query = '{service_name=~"data-platform-(api|worker|scheduler)"} '
    query += f'| workspace_id="{workspace_id}"'
    if severity:
        query += f' | level="{severity}"'
    if correlation_id:
        query += f' | correlation_id="{correlation_id}"'
    start_ns = int(start.timestamp() * 1_000_000_000)
    end_ns = int(end.timestamp() * 1_000_000_000)
    backends = MonitoringBackends(get_settings(), timeout_seconds=10.0)
    try:
        entries = await backends.loki_query(
            query,
            start_ns,
            end_ns,
            limit,
        )
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    verified: list[dict[str, object]] = []
    discarded = 0
    for timestamp, line in entries:
        if not re.fullmatch(r"[0-9]{1,19}", timestamp) or not start_ns <= int(timestamp) <= end_ns:
            discarded += 1
            continue
        try:
            body: object = json.loads(line)
        except (ValueError, RecursionError):
            discarded += 1
            continue
        if not is_json_object(body) or body.get("workspace_id") != str(workspace_id):
            discarded += 1
            continue
        level = body.get("level")
        level = (
            {"WARNING": "WARN", "CRITICAL": "FATAL"}.get(level, level)
            if isinstance(level, str)
            else None
        )
        request_id = body.get("correlation_id")
        if (severity and level != severity) or (correlation_id and request_id != correlation_id):
            discarded += 1
            continue
        verified.append(
            {
                "timestamp": timestamp,
                "line": line,
                "level": level,
                "service": body.get("service") if isinstance(body.get("service"), str) else None,
                "message": body.get("message") if isinstance(body.get("message"), str) else None,
                "correlation_id": request_id if isinstance(request_id, str) else None,
            }
        )
    verified.sort(key=lambda entry: int(str(entry["timestamp"])), reverse=True)
    state = (
        "partial"
        if discarded and verified
        else "unverified_entries"
        if discarded
        else "available"
        if verified
        else "no_recent_entries"
    )
    return {
        "data": verified[:limit],
        "meta": {
            "period": period,
            "request_id": getattr(request.state, "correlation_id", "unknown"),
            "telemetry_state": state,
            "limit": limit,
        },
    }


@router.get("/workspaces/{workspace_id}/monitoring/traces")
async def workspace_traces(
    workspace_id: UUID,
    request: Request,
    period: Literal["1h", "6h", "24h", "7d"] = Query("24h"),
    limit: int = Query(50, ge=1, le=100),
    _context: WorkspaceContext = Depends(require_workspace_permission("monitoring.read")),
) -> dict[str, object]:
    end = datetime.now(UTC)
    start = end - timedelta(hours=_RANGE_HOURS[period])
    try:
        traces = await MonitoringBackends(get_settings()).tempo_search(
            str(workspace_id),
            int(start.timestamp()),
            int(end.timestamp()),
            limit,
        )
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    summaries: list[dict[str, object]] = []
    seen: set[str] = set()
    discarded = 0
    for trace in traces:
        trace_id = trace.get("traceID")
        if (
            not isinstance(trace_id, str)
            or not re.fullmatch(r"[a-fA-F0-9]{32}", trace_id)
            or int(trace_id, 16) == 0
        ):
            discarded += 1
            continue
        trace_id = trace_id.lower()
        if trace_id in seen:
            continue
        seen.add(trace_id)
        timestamp = trace.get("startTimeUnixNano")
        valid_timestamp = (
            isinstance(timestamp, str)
            and bool(re.fullmatch(r"[0-9]{1,19}", timestamp))
            and int(timestamp) > 0
        )
        duration = trace.get("durationMs")
        if (
            isinstance(duration, bool)
            or not isinstance(duration, (int, float))
            or not (0 <= duration <= 1_000_000_000_000)
        ):
            duration = None
        summaries.append(
            {
                "traceID": trace_id,
                "rootTraceName": (
                    operation[:240]
                    if isinstance(operation := trace.get("rootTraceName"), str)
                    and operation.strip()
                    else None
                ),
                "rootServiceName": (
                    service[:120]
                    if isinstance(service := trace.get("rootServiceName"), str) and service.strip()
                    else None
                ),
                "startTimeUnixNano": timestamp if valid_timestamp else None,
                "durationMs": duration,
            }
        )
    summaries.sort(key=lambda item: int(str(item["startTimeUnixNano"] or 0)), reverse=True)
    state = (
        "partial"
        if discarded and summaries
        else "unverified_entries"
        if discarded
        else "available"
        if summaries
        else "no_recent_entries"
    )
    return {
        "data": summaries[:limit],
        "meta": {
            "period": period,
            "request_id": getattr(request.state, "correlation_id", "unknown"),
            "telemetry_state": state,
            "limit": limit,
        },
    }


async def _workspace_failure_alerts(
    workspace_id: UUID,
    session: AsyncSession,
) -> list[dict[str, object]]:
    now = datetime.now(UTC)
    since = now - timedelta(days=_WORKSPACE_ALERT_HISTORY_DAYS)
    pipeline_failures = (
        await session.execute(
            select(PipelineRun, Pipeline.name)
            .join(Pipeline, Pipeline.id == PipelineRun.pipeline_id)
            .where(
                PipelineRun.workspace_id == workspace_id,
                Pipeline.workspace_id == workspace_id,
                PipelineRun.status.in_(("failed", "error")),
                PipelineRun.created_at.between(since, now),
            )
            .order_by(PipelineRun.created_at.desc())
            .limit(100)
        )
    ).all()
    ingestion_failures = (
        await session.scalars(
            select(IngestionRun)
            .where(
                IngestionRun.workspace_id == workspace_id,
                IngestionRun.status.in_(("failed", "error")),
                IngestionRun.created_at.between(since, now),
            )
            .order_by(IngestionRun.created_at.desc())
            .limit(100)
        )
    ).all()
    processing_failures = (
        await session.scalars(
            select(ProcessingRun)
            .where(
                ProcessingRun.workspace_id == workspace_id,
                ProcessingRun.status.in_(("failed", "error")),
                ProcessingRun.created_at.between(since, now),
            )
            .order_by(ProcessingRun.created_at.desc())
            .limit(100)
        )
    ).all()
    alerts: list[dict[str, object]] = []
    for run, pipeline_name in pipeline_failures:
        alerts.append(
            {
                "fingerprint": f"pipeline_run:{run.id}",
                "alert_name": "PipelineRunFailed",
                "summary": f"Pipeline run failed: {pipeline_name}",
                "resource_id": str(run.id),
                "resource_type": "pipeline_run",
                "status": run.status,
                "created_at": run.created_at.isoformat(),
            }
        )
    alerts.extend(
        {
            "fingerprint": f"ingestion_run:{run.id}",
            "alert_name": "IngestionRunFailed",
            "summary": f"Ingestion run failed: {run.error_code or 'unknown error'}",
            "resource_id": str(run.id),
            "resource_type": "ingestion_run",
            "status": run.status,
            "created_at": run.created_at.isoformat(),
        }
        for run in ingestion_failures
    )
    alerts.extend(
        {
            "fingerprint": f"processing_run:{run.id}",
            "alert_name": "ProcessingRunFailed",
            "summary": f"Processing run failed: {run.error_code or 'unknown error'}",
            "resource_id": str(run.id),
            "resource_type": "processing_run",
            "status": run.status,
            "created_at": run.created_at.isoformat(),
        }
        for run in processing_failures
    )
    fingerprints = [str(alert["fingerprint"]) for alert in alerts]
    latest_actions: dict[str, MonitoringAction] = {}
    if fingerprints:
        actions = (
            await session.scalars(
                select(MonitoringAction)
                .where(
                    MonitoringAction.workspace_id == workspace_id,
                    MonitoringAction.alert_fingerprint.in_(fingerprints),
                )
                .order_by(MonitoringAction.created_at.desc())
            )
        ).all()
        for action in actions:
            latest_actions.setdefault(action.alert_fingerprint, action)
    for alert in alerts:
        action = latest_actions.get(str(alert["fingerprint"]))
        alert["acknowledged"] = action is not None and action.action == "acknowledged"
        alert["acknowledged_at"] = action.created_at.isoformat() if action else None
        alert["acknowledgement_note"] = action.note if action else None
    return sorted(
        alerts, key=lambda row: (str(row["created_at"]), str(row["fingerprint"])), reverse=True
    )


@router.get("/workspaces/{workspace_id}/monitoring/alerts")
async def workspace_alerts(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("monitoring.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    alerts = await _workspace_failure_alerts(workspace_id, session)
    return {
        "data": alerts,
        "meta": {
            "request_id": getattr(request.state, "correlation_id", "unknown"),
            "source": "workspace_run_records",
            "history_days": _WORKSPACE_ALERT_HISTORY_DAYS,
            "limit_per_resource_type": 100,
        },
    }


@router.post("/workspaces/{workspace_id}/monitoring/alerts/{alert_type}/{resource_id}/acknowledge")
async def acknowledge_workspace_alert(
    workspace_id: UUID,
    alert_type: Literal["pipeline_run", "ingestion_run", "processing_run"],
    resource_id: UUID,
    request: Request,
    payload: AlertActionRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("monitoring.alerts.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    model = {
        "pipeline_run": PipelineRun,
        "ingestion_run": IngestionRun,
        "processing_run": ProcessingRun,
    }[alert_type]
    now = datetime.now(UTC)
    row = await session.scalar(
        select(model)
        .where(
            model.id == resource_id,
            model.workspace_id == workspace_id,
            model.status.in_(("failed", "error")),
            model.created_at.between(now - timedelta(days=_WORKSPACE_ALERT_HISTORY_DAYS), now),
        )
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Failed workspace alert not found")
    fingerprint = f"{alert_type}:{resource_id}"
    # Serialize acknowledgments for the same source run and keep the first audit record.
    existing = await session.scalar(
        select(MonitoringAction)
        .where(
            MonitoringAction.workspace_id == workspace_id,
            MonitoringAction.alert_fingerprint == fingerprint,
            MonitoringAction.action == "acknowledged",
        )
        .order_by(MonitoringAction.created_at, MonitoringAction.id)
        .limit(1)
    )
    if existing is not None:
        return {
            "data": {
                "fingerprint": fingerprint,
                "action": existing.action,
                "acknowledged_at": existing.created_at.isoformat(),
                "note": existing.note,
            },
            "meta": {"request_id": context.correlation_id},
        }

    alert_name = {
        "pipeline_run": "PipelineRunFailed",
        "ingestion_run": "IngestionRunFailed",
        "processing_run": "ProcessingRunFailed",
    }[alert_type]
    action_id = uuid4()
    action = MonitoringAction(
        id=action_id,
        workspace_id=workspace_id,
        alert_fingerprint=fingerprint,
        alert_name=alert_name,
        actor_id=await _workspace_actor_id(context, session),
        action="acknowledged",
        note=payload.note,
        expires_at=None,
        request_id=context.correlation_id,
        created_at=now,
    )
    session.add(action)
    session.add(
        _audit_entry(
            workspace_id=workspace_id,
            actor_id=action.actor_id,
            actor_type=context.principal.principal_type,
            action="monitoring.alert.acknowledged",
            resource_id=action_id,
            request_id=context.correlation_id,
            summary=f"Acknowledged {alert_name}",
            metadata={"alert_fingerprint": fingerprint},
        )
    )
    await session.commit()
    return {
        "data": {
            "fingerprint": fingerprint,
            "action": action.action,
            "acknowledged_at": now.isoformat(),
            "note": action.note,
        },
        "meta": {"request_id": context.correlation_id},
    }


async def _active_alert_by_fingerprint(
    fingerprint: str,
    backends: MonitoringBackends,
) -> tuple[Mapping[str, object], dict[str, str]]:
    try:
        alerts = await backends.alertmanager_alerts()
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    for alert in alerts:
        labels = alert.get("labels")
        if alert.get("fingerprint") == fingerprint and is_json_object(labels):
            string_labels = {key: value for key, value in labels.items() if isinstance(value, str)}
            return alert, string_labels
    raise HTTPException(status_code=404, detail="Active platform alert not found")


async def _sync_platform_incidents(
    alerts: Sequence[Mapping[str, object]],
    session: AsyncSession,
) -> None:
    now = datetime.now(UTC)
    active_fingerprints: set[str] = set()
    for alert in alerts:
        labels_value = alert.get("labels")
        annotations_value = alert.get("annotations")
        fingerprint = alert.get("fingerprint")
        if not is_json_object(labels_value) or not isinstance(fingerprint, str):
            raise HTTPException(status_code=502, detail="Alertmanager returned an invalid alert")
        labels = {key: value for key, value in labels_value.items() if isinstance(value, str)}
        annotations = (
            {key: value for key, value in annotations_value.items() if isinstance(value, str)}
            if is_json_object(annotations_value)
            else {}
        )
        alert_name = labels.get("alertname", "UnnamedAlert")
        started_value = alert.get("startsAt")
        try:
            started_at = (
                datetime.fromisoformat(started_value.replace("Z", "+00:00"))
                if isinstance(started_value, str)
                else now
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=502,
                detail="Alertmanager returned an invalid alert",
            ) from exc
        incident = await session.scalar(
            select(MonitoringIncident).where(
                MonitoringIncident.source == "alertmanager",
                MonitoringIncident.fingerprint == fingerprint,
            )
        )
        severity = labels.get("severity", "unknown")
        summary = annotations.get("summary", alert_name)
        description = annotations.get("description")
        if incident is None:
            incident = MonitoringIncident(
                workspace_id=None,
                source="alertmanager",
                fingerprint=fingerprint,
                alert_name=alert_name[:255],
                severity=severity[:16],
                status="firing",
                summary=summary[:500],
                description=description[:2000] if description else None,
                labels=labels,
                annotations=annotations,
                started_at=started_at,
                last_seen_at=now,
                resolved_at=None,
            )
            session.add(incident)
        else:
            incident.severity = severity[:16]
            incident.status = "firing"
            incident.summary = summary[:500]
            incident.description = description[:2000] if description else None
            incident.labels = labels
            incident.annotations = annotations
            incident.last_seen_at = now
            incident.resolved_at = None
        notification_alert = await session.scalar(
            select(NotificationAlert).where(
                NotificationAlert.source == "alertmanager",
                NotificationAlert.fingerprint == fingerprint,
            )
        )
        if notification_alert is None:
            session.add(
                NotificationAlert(
                    workspace_id=None,
                    rule_id=None,
                    source="alertmanager",
                    fingerprint=fingerprint,
                    alert_name=alert_name[:255],
                    severity=severity[:16]
                    if severity in {"informational", "warning", "error", "critical"}
                    else "warning",
                    status="firing",
                    summary=summary[:500],
                    description=description[:2000] if description else None,
                    labels=labels,
                    annotations=annotations,
                    assigned_to=None,
                    acknowledged_by=None,
                    started_at=started_at,
                    last_seen_at=now,
                    acknowledged_at=None,
                    silenced_until=None,
                    escalated_at=None,
                    resolved_at=None,
                    escalation_level=0,
                )
            )
        else:
            notification_alert.severity = (
                severity[:16]
                if severity in {"informational", "warning", "error", "critical"}
                else "warning"
            )
            notification_alert.status = "firing"
            notification_alert.summary = summary[:500]
            notification_alert.description = description[:2000] if description else None
            notification_alert.labels = labels
            notification_alert.annotations = annotations
            notification_alert.last_seen_at = now
            notification_alert.resolved_at = None
        active_fingerprints.add(fingerprint)
    open_incidents = (
        await session.scalars(
            select(MonitoringIncident).where(
                MonitoringIncident.source == "alertmanager",
                MonitoringIncident.workspace_id.is_(None),
                MonitoringIncident.status == "firing",
            )
        )
    ).all()
    for incident in open_incidents:
        if incident.fingerprint not in active_fingerprints:
            incident.status = "resolved"
            incident.resolved_at = now
            incident.last_seen_at = now
    open_notification_alerts = (
        await session.scalars(
            select(NotificationAlert).where(
                NotificationAlert.source == "alertmanager",
                NotificationAlert.workspace_id.is_(None),
                NotificationAlert.status.in_(("pending", "firing", "acknowledged")),
            )
        )
    ).all()
    for notification_alert in open_notification_alerts:
        if notification_alert.fingerprint not in active_fingerprints:
            notification_alert.status = "resolved"
            notification_alert.resolved_at = now
            notification_alert.last_seen_at = now
    await session.flush()


@router.get("/monitoring/platform/services")
async def platform_services(
    request: Request,
    _principal: Principal = Depends(require_platform_admin),
) -> dict[str, object]:
    try:
        services = _prometheus_service_rows(
            await MonitoringBackends(get_settings()).prometheus_query("up")
        )
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    return {
        "data": {
            "observed_at": datetime.now(UTC).isoformat(),
            "telemetry_state": "available" if services else "no_service_series",
            "services": services,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/monitoring/platform/infrastructure")
async def platform_infrastructure(
    request: Request,
    _principal: Principal = Depends(require_platform_admin),
) -> dict[str, object]:
    queries = {
        "memory_total_bytes": "node_memory_MemTotal_bytes",
        "memory_available_bytes": "node_memory_MemAvailable_bytes",
        "cpu_busy_percent": '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))',
        "postgres_up": "pg_up",
        "redis_up": "redis_up",
        "containers": "count(container_last_seen)",
    }
    backends = MonitoringBackends(get_settings())
    try:
        results = await asyncio.gather(
            *(backends.prometheus_query(query) for query in queries.values())
        )
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    metrics: dict[str, float | None] = {}
    metric_states: dict[str, str] = {}
    for name, values in zip(queries, results, strict=True):
        value = _scalar_value(values[0]) if len(values) == 1 else None
        if value is not None and (
            value < 0
            or (name.endswith("_up") and value not in (0, 1))
            or (name == "cpu_busy_percent" and value > 100)
        ):
            value = None
        metrics[name] = value
        metric_states[name] = (
            "multiple_series"
            if len(values) > 1
            else "no_series"
            if not values
            else "invalid_sample"
            if value is None
            else "measured"
        )
    measured = sum(value is not None for value in metrics.values())
    return {
        "data": {
            "observed_at": datetime.now(UTC).isoformat(),
            "metrics": metrics,
            "metric_states": metric_states,
            "telemetry_state": (
                "available" if measured == len(metrics) else "partial" if measured else "unknown"
            ),
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/monitoring/platform/slo")
async def platform_slo(
    request: Request,
    period: Literal["1h", "6h", "24h", "7d"] = Query("24h"),
    _principal: Principal = Depends(require_platform_admin),
) -> dict[str, object]:
    hours = _RANGE_HOURS[period]
    availability_query = (
        f'sum(increase(core_http_requests_total{{status!~"5.."}}[{period}])) / '
        f"sum(increase(core_http_requests_total[{period}]))"
    )
    latency_query = (
        "histogram_quantile(0.95, "
        "sum by (le) "
        f"(rate(core_http_request_duration_seconds_bucket[{period}])))"
    )
    backend = MonitoringBackends(get_settings())
    try:
        availability_results, latency_results, total_results = await asyncio.gather(
            backend.prometheus_query(availability_query),
            backend.prometheus_query(latency_query),
            backend.prometheus_query(f"sum(increase(core_http_requests_total[{period}]))"),
        )
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    availability = (
        _scalar_value(availability_results[0]) if len(availability_results) == 1 else None
    )
    p95_seconds = _scalar_value(latency_results[0]) if len(latency_results) == 1 else None
    total_requests = _scalar_value(total_results[0]) if len(total_results) == 1 else None
    if availability is not None and not 0 <= availability <= 1:
        availability = None
    if p95_seconds is not None and p95_seconds < 0:
        p95_seconds = None
    if total_requests is not None and total_requests < 0:
        total_requests = None
    error_budget_consumed = (
        max(0.0, (1.0 - availability) / (1.0 - _PLATFORM_SLO_AVAILABILITY)) * 100
        if availability is not None
        else None
    )
    enough_samples = total_requests is not None and total_requests >= 100
    if total_requests is None:
        telemetry_state = "no_request_series"
    elif not enough_samples:
        telemetry_state = "insufficient_samples"
    elif availability is None and p95_seconds is None:
        telemetry_state = "no_objective_series"
    elif availability is None or p95_seconds is None:
        telemetry_state = "partial"
    else:
        telemetry_state = "measured"
    return {
        "data": {
            "period": period,
            "window_hours": hours,
            "observed_at": datetime.now(UTC).isoformat(),
            "telemetry_state": telemetry_state,
            "availability": {
                "target": _PLATFORM_SLO_AVAILABILITY,
                "measured": availability if enough_samples else None,
                "met": (
                    availability >= _PLATFORM_SLO_AVAILABILITY
                    if enough_samples and availability is not None
                    else None
                ),
                "error_budget_consumed_percent": (
                    error_budget_consumed if enough_samples else None
                ),
            },
            "latency_p95": {
                "target_seconds": _PLATFORM_SLO_P95_SECONDS,
                "measured_seconds": p95_seconds if enough_samples else None,
                "met": (
                    p95_seconds <= _PLATFORM_SLO_P95_SECONDS
                    if enough_samples and p95_seconds is not None
                    else None
                ),
            },
            "request_count": total_requests,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


def _platform_alert_suppression(
    alert: dict[str, object],
) -> tuple[bool | None, bool | None, bool | None]:
    """Return provider-observed silence, inhibition and mute; None means unknown."""
    status = alert.get("status")
    if not is_json_object(status):
        return None, None, None

    def observed(key: str) -> bool | None:
        value = status.get(key)
        if not isinstance(value, list):
            return None
        entries = cast(list[object], value)
        if not all(isinstance(entry, str) and bool(entry.strip()) for entry in entries):
            return None
        return bool(entries)

    silenced, inhibited, muted = (
        observed("silencedBy"),
        observed("inhibitedBy"),
        observed("mutedBy"),
    )
    state = status.get("state")
    flags = (silenced, inhibited, muted)
    if any(flag is None for flag in flags):
        return None, None, None
    if (state == "active" and not any(flags)) or (state == "suppressed" and any(flags)):
        return flags
    return None, None, None


@router.get("/monitoring/platform/alerts")
async def platform_alerts(
    request: Request,
    _principal: Principal = Depends(require_platform_admin),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    backend = MonitoringBackends(get_settings())
    try:
        alerts = await backend.alertmanager_alerts()
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    await _sync_platform_incidents(alerts, session)
    active_fingerprints = [str(alert.get("fingerprint")) for alert in alerts]
    actions: list[MonitoringAction] = []
    if active_fingerprints:
        actions = list(
            (
                await session.scalars(
                    select(MonitoringAction)
                    .where(
                        MonitoringAction.workspace_id.is_(None),
                        MonitoringAction.alert_fingerprint.in_(active_fingerprints),
                    )
                    .order_by(MonitoringAction.created_at.desc(), MonitoringAction.id.desc())
                )
            ).all()
        )
    latest_actions: dict[str, MonitoringAction] = {}
    latest_acknowledgments: dict[str, MonitoringAction] = {}
    for action in actions:
        latest_actions.setdefault(action.alert_fingerprint, action)
        if action.action == "acknowledged":
            latest_acknowledgments.setdefault(action.alert_fingerprint, action)
    data: list[dict[str, object]] = []
    for alert in alerts:
        fingerprint = alert.get("fingerprint")
        labels = alert.get("labels")
        annotations = alert.get("annotations")
        if not isinstance(fingerprint, str):
            continue
        labels = labels if is_json_object(labels) else {}
        annotations = annotations if is_json_object(annotations) else {}
        action = latest_actions.get(fingerprint)
        acknowledgment = latest_acknowledgments.get(fingerprint)
        started = alert.get("startsAt")
        try:
            started_at = datetime.fromisoformat(started) if isinstance(started, str) else None
        except ValueError:
            started_at = None
        if acknowledgment is not None and (
            started_at is None
            or started_at.tzinfo is None
            or acknowledgment.created_at < started_at
        ):
            acknowledgment = None
        silenced, inhibited, muted = _platform_alert_suppression(alert)
        data.append(
            {
                "fingerprint": fingerprint,
                "alert_name": labels.get("alertname", "UnnamedAlert"),
                "severity": labels.get("severity", "unknown"),
                "summary": annotations.get("summary", "Alert is firing"),
                "description": annotations.get("description"),
                "labels": labels,
                "annotations": annotations,
                "acknowledged": acknowledgment is not None,
                "acknowledged_at": acknowledgment.created_at.isoformat()
                if acknowledgment
                else None,
                "silenced": silenced,
                "inhibited": inhibited,
                "muted": muted,
                "action_at": action.created_at.isoformat() if action else None,
                "action_note": action.note if action else None,
            }
        )
    incidents = (
        await session.scalars(
            select(MonitoringIncident)
            .where(
                MonitoringIncident.source == "alertmanager",
                MonitoringIncident.workspace_id.is_(None),
            )
            .order_by(MonitoringIncident.started_at.desc())
            .limit(200)
        )
    ).all()
    await session.commit()
    return {
        "data": {
            "active": data,
            "history": [
                {
                    "fingerprint": incident.fingerprint,
                    "alert_name": incident.alert_name,
                    "severity": incident.severity,
                    "status": incident.status,
                    "summary": incident.summary,
                    "started_at": incident.started_at.isoformat(),
                    "resolved_at": incident.resolved_at.isoformat()
                    if incident.resolved_at
                    else None,
                }
                for incident in incidents
            ],
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/monitoring/platform/silences")
async def platform_silences(
    request: Request,
    _principal: Principal = Depends(require_platform_admin),
) -> dict[str, object]:
    try:
        silences = await MonitoringBackends(get_settings()).alertmanager_silences()
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    data = [
        {
            "id": item.get("id"),
            "status": item.get("status"),
            "starts_at": item.get("startsAt"),
            "ends_at": item.get("endsAt"),
            "comment": item.get("comment"),
            "matchers": item.get("matchers"),
        }
        for item in silences
    ]
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/monitoring/platform/alerts/{fingerprint}/acknowledge")
async def acknowledge_platform_alert(
    request: Request,
    fingerprint: Annotated[
        str,
        Path(min_length=1, max_length=128, pattern=r"^[a-fA-F0-9]+$"),
    ],
    payload: AlertActionRequest,
    principal: Principal = Depends(require_platform_admin),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    backend = MonitoringBackends(get_settings())
    _, labels = await _active_alert_by_fingerprint(fingerprint, backend)
    alert_name = labels.get("alertname", "UnnamedAlert")
    request_id = getattr(request.state, "correlation_id", "unknown")
    action_id = uuid4()
    action = MonitoringAction(
        id=action_id,
        workspace_id=None,
        alert_fingerprint=fingerprint,
        alert_name=alert_name[:255],
        actor_id=await _platform_actor_id(principal, session),
        action="acknowledged",
        note=payload.note,
        expires_at=None,
        request_id=request_id,
        created_at=datetime.now(UTC),
    )
    session.add(action)
    notification_alert = await session.scalar(
        select(NotificationAlert).where(
            NotificationAlert.source == "alertmanager",
            NotificationAlert.fingerprint == fingerprint,
        )
    )
    if notification_alert is not None:
        notification_alert.status = "acknowledged"
        notification_alert.acknowledged_by = action.actor_id
        notification_alert.acknowledged_at = action.created_at
        notification_alert.last_seen_at = action.created_at
    await session.commit()
    return {
        "data": {
            "fingerprint": fingerprint,
            "action": action.action,
            "created_at": action.created_at.isoformat(),
            "note": action.note,
        },
        "meta": {"request_id": request_id},
    }


@router.delete("/monitoring/platform/silences/{silence_id}")
async def unsilence_platform_alert(
    request: Request,
    silence_id: Annotated[
        str,
        Path(min_length=1, max_length=128, pattern=r"^[a-fA-F0-9-]+$"),
    ],
    principal: Principal = Depends(require_platform_admin),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    prior_action = await session.scalar(
        select(MonitoringAction)
        .where(
            MonitoringAction.silence_id == silence_id,
            MonitoringAction.action == "silenced",
            MonitoringAction.workspace_id.is_(None),
        )
        .order_by(MonitoringAction.created_at.desc())
    )
    try:
        await MonitoringBackends(get_settings()).delete_silence(silence_id)
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    now = datetime.now(UTC)
    request_id = getattr(request.state, "correlation_id", "unknown")
    action_id = uuid4()
    action = MonitoringAction(
        id=action_id,
        workspace_id=None,
        alert_fingerprint=(
            prior_action.alert_fingerprint if prior_action else f"silence:{silence_id}"
        ),
        alert_name=prior_action.alert_name if prior_action else "AlertmanagerSilence",
        silence_id=silence_id,
        actor_id=await _platform_actor_id(principal, session),
        action="unsilenced",
        note=None,
        expires_at=None,
        request_id=request_id,
        created_at=now,
    )
    session.add(action)
    notification_alert = await session.scalar(
        select(NotificationAlert).where(
            NotificationAlert.source == "alertmanager",
            NotificationAlert.fingerprint
            == (prior_action.alert_fingerprint if prior_action else f"silence:{silence_id}"),
        )
    )
    if notification_alert is not None:
        notification_alert.silenced_until = None
        notification_alert.last_seen_at = now
    await session.commit()
    return {
        "data": {
            "silence_id": silence_id,
            "action": action.action,
            "created_at": now.isoformat(),
        },
        "meta": {"request_id": request_id},
    }


@router.post("/monitoring/platform/alerts/{fingerprint}/silence")
async def silence_platform_alert(
    request: Request,
    fingerprint: Annotated[
        str,
        Path(min_length=1, max_length=128, pattern=r"^[a-fA-F0-9]+$"),
    ],
    payload: AlertSilenceRequest,
    principal: Principal = Depends(require_platform_admin),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    backend = MonitoringBackends(get_settings())
    _alert, labels = await _active_alert_by_fingerprint(fingerprint, backend)
    matchers = [
        {"name": key, "value": value, "isRegex": False, "isEqual": True}
        for key, value in labels.items()
        if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key) and len(value) <= 256
    ]
    if not matchers or len(matchers) > 20:
        raise HTTPException(status_code=502, detail="Alert labels cannot be safely silenced")
    now = datetime.now(UTC)
    expires_at = now + timedelta(minutes=payload.duration_minutes)
    try:
        silence_id = await backend.create_silence(
            {
                "matchers": matchers,
                "startsAt": now.isoformat(),
                "endsAt": expires_at.isoformat(),
                "createdBy": "platform-admin",
                "comment": (payload.note or "Silenced from the monitoring console")[:500],
            }
        )
    except MonitoringBackendUnavailable as exc:
        raise _http_backend_error(exc) from exc
    alert_name = labels.get("alertname", "UnnamedAlert")
    request_id = getattr(request.state, "correlation_id", "unknown")
    action_id = uuid4()
    action = MonitoringAction(
        id=action_id,
        workspace_id=None,
        alert_fingerprint=fingerprint,
        alert_name=alert_name[:255],
        silence_id=silence_id,
        actor_id=await _platform_actor_id(principal, session),
        action="silenced",
        note=payload.note,
        expires_at=expires_at,
        request_id=request_id,
        created_at=now,
    )
    session.add(action)
    notification_alert = await session.scalar(
        select(NotificationAlert).where(
            NotificationAlert.source == "alertmanager",
            NotificationAlert.fingerprint == fingerprint,
        )
    )
    if notification_alert is not None:
        notification_alert.silenced_until = expires_at
        notification_alert.last_seen_at = now
    await session.commit()
    return {
        "data": {
            "fingerprint": fingerprint,
            "silence_id": silence_id,
            "expires_at": expires_at.isoformat(),
        },
        "meta": {"request_id": request_id},
    }
