from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....connectors.base import (
    ConnectorError,
    ConnectorResult,
    FieldDefinition,
    StreamDefinition,
)
from ....connectors.builtins import register_builtins
from ....connectors.registry import connector_registry
from ....connectors.runtime import (
    create_connector,
    execute_sync,
    persist_batch,
    persist_schema,
    resolve_credential,
)
from ....connectors.webhook import verify_webhook_signature, webhook_records
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.connector import Connector, DataSource
from ....models.ingestion import (
    IngestionBatch,
    IngestionRun,
    RawObjectManifest,
    WebhookReceipt,
)
from ....models.pipeline import Checkpoint
from ....notifications.engine import enqueue_notification_event
from ....repositories.resources import DataSourceRepository

register_builtins()

router = APIRouter(prefix="/workspaces/{workspace_id}/data-sources", tags=["connectors"])
MAX_PREVIEW = 100
MAX_WEBHOOK_BYTES = 1_048_576


class SyncRequest(BaseModel):
    mode: Literal["full_refresh", "incremental"] = "full_refresh"
    limit: int | None = Field(default=None, ge=1, le=100_000)
    batch_size: int = Field(default=500, ge=1, le=5000)


async def _load_source(
    session: AsyncSession,
    workspace_id: UUID,
    source_id: UUID,
) -> tuple[DataSource, Connector]:
    source = await DataSourceRepository(session).get(workspace_id, source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Data source not found")
    connector = await session.scalar(select(Connector).where(Connector.id == source.connector_id))
    if connector is None:
        raise HTTPException(status_code=404, detail="Connector not found")
    return source, connector


def _connector_error(exc: ConnectorError) -> HTTPException:
    status = 503 if exc.retryable else 400
    if exc.code in {"CONNECTOR_NOT_FOUND", "CONNECTOR_NOT_IMPLEMENTED", "CREDENTIAL_UNAVAILABLE"}:
        status = 409
    if exc.code in {"UNSAFE_URL", "UNSAFE_FILE_PATH", "INLINE_SECRET_REJECTED"}:
        status = 422
    return HTTPException(
        status_code=status,
        detail={"code": exc.code, "message": exc.message, "retryable": exc.retryable},
    )


def _run_document(run: IngestionRun) -> dict[str, object]:
    return {
        "id": str(run.id),
        "data_source_id": str(run.data_source_id),
        "trigger_type": run.trigger_type,
        "mode": run.mode,
        "status": run.status,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
        "records_extracted": run.records_extracted,
        "batches_written": run.batches_written,
        "error_code": run.error_code,
        "error_summary": run.error_summary,
        "error_retryable": run.error_retryable,
        "cancel_requested": run.cancel_requested,
        "checkpoint": run.checkpoint_snapshot,
        "created_at": run.created_at.isoformat(),
    }


@router.post("/{source_id}/test")
async def test_connection(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source, connector = await _load_source(session, workspace_id, source_id)
    if connector.key == "webhooks":
        raise HTTPException(status_code=422, detail="Webhook sources accept only inbound events.")
    try:
        instance = await create_connector(session, workspace_id, source, connector)
        result = await instance.test_connection()
    except ConnectorError as exc:
        source.last_connection_test_at = datetime.now(UTC)
        if source.status in {"draft", "active", "error"}:
            source.status = "error"
        enqueue_notification_event(
            session,
            workspace_id=workspace_id,
            event_type="data_source.connection_failed",
            aggregate_type="data_source",
            aggregate_id=source.id,
        )
        await session.commit()
        raise _connector_error(exc) from exc
    source.last_connection_test_at = datetime.now(UTC)
    if source.status in {"draft", "error"}:
        source.status = "active"
    await session.commit()
    return {
        "data": {"success": True, "sample_count": len(result.records)},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/{source_id}/discover")
async def discover_schema(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source, connector = await _load_source(session, workspace_id, source_id)
    try:
        instance = await create_connector(session, workspace_id, source, connector)
        definitions = await instance.discover()
        streams = await persist_schema(session, workspace_id, source, definitions)
    except ConnectorError as exc:
        raise _connector_error(exc) from exc
    return {
        "data": {"streams": streams},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}/preview")
async def preview_source(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    stream: str | None = Query(default=None, max_length=255),
    limit: int = Query(default=20, ge=1, le=MAX_PREVIEW),
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source, connector = await _load_source(session, workspace_id, source_id)
    try:
        instance = await create_connector(session, workspace_id, source, connector)
        result = await instance.preview(stream, limit)
    except ConnectorError as exc:
        raise _connector_error(exc) from exc
    return {
        "data": {
            "records": [dict(record) for record in result.records],
            "count": len(result.records),
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/{source_id}/sync")
async def sync_source(
    workspace_id: UUID,
    source_id: UUID,
    payload: SyncRequest,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source, connector = await _load_source(session, workspace_id, source_id)
    if connector.key == "webhooks":
        raise HTTPException(status_code=422, detail="Webhook sources accept only inbound events.")
    registration = connector_registry.get(connector.key)
    if payload.mode == "incremental" and not registration.capabilities.incremental:
        raise HTTPException(
            status_code=422, detail="This connector does not support incremental sync."
        )
    if payload.mode == "incremental":
        configuration = source.configuration
        has_incremental_cursor = (
            connector.key in {"postgresql", "mysql"}
            and isinstance(configuration.get("cursor_field"), str)
        ) or connector.key in {"mongodb", "rss"}
        if not has_incremental_cursor:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Incremental sync requires a configured source cursor or pagination strategy."
                ),
            )
    try:
        instance = await create_connector(session, workspace_id, source, connector)
    except ConnectorError as exc:
        raise _connector_error(exc) from exc
    run = IngestionRun(
        workspace_id=workspace_id,
        data_source_id=source.id,
        trigger_type="manual",
        mode=payload.mode,
        status="queued",
        checkpoint_snapshot={},
    )
    session.add(run)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409, detail="An ingestion run is already active for this source."
        ) from exc
    run = await execute_sync(
        session,
        workspace_id,
        source,
        instance,
        run,
        limit=payload.limit,
        batch_size=payload.batch_size,
    )
    return {
        "data": _run_document(run),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}/runs")
async def list_runs(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _load_source(session, workspace_id, source_id)
    rows = (
        await session.scalars(
            select(IngestionRun)
            .where(
                IngestionRun.workspace_id == workspace_id,
                IngestionRun.data_source_id == source_id,
            )
            .order_by(IngestionRun.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    return {
        "data": [_run_document(run) for run in rows],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}/runs/{run_id}")
async def get_run(
    workspace_id: UUID,
    source_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(IngestionRun).where(
            IngestionRun.id == run_id,
            IngestionRun.workspace_id == workspace_id,
            IngestionRun.data_source_id == source_id,
        )
    )
    if run is None:
        raise HTTPException(status_code=404, detail="Ingestion run not found")
    return {
        "data": _run_document(run),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/{source_id}/runs/{run_id}/cancel")
async def cancel_run(
    workspace_id: UUID,
    source_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(IngestionRun).where(
            IngestionRun.id == run_id,
            IngestionRun.workspace_id == workspace_id,
            IngestionRun.data_source_id == source_id,
        )
    )
    if run is None:
        raise HTTPException(status_code=404, detail="Ingestion run not found")
    if run.status not in {"queued", "running"}:
        raise HTTPException(
            status_code=409, detail="Only queued or running ingestion can be cancelled."
        )
    run.cancel_requested = True
    if run.status == "queued":
        run.status = "cancelled"
        run.completed_at = datetime.now(UTC)
    await session.commit()
    return {
        "data": _run_document(run),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/{source_id}/runs/{run_id}/retry")
async def retry_run(
    workspace_id: UUID,
    source_id: UUID,
    run_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    previous = await session.scalar(
        select(IngestionRun).where(
            IngestionRun.id == run_id,
            IngestionRun.workspace_id == workspace_id,
            IngestionRun.data_source_id == source_id,
            IngestionRun.status.in_(("failed", "cancelled")),
        )
    )
    if previous is None:
        raise HTTPException(status_code=404, detail="Retryable ingestion run not found")
    source, connector = await _load_source(session, workspace_id, source_id)
    try:
        instance = await create_connector(session, workspace_id, source, connector)
    except ConnectorError as exc:
        raise _connector_error(exc) from exc
    retry = IngestionRun(
        workspace_id=workspace_id,
        data_source_id=source.id,
        trigger_type="retry",
        mode=previous.mode,
        status="queued",
        checkpoint_snapshot=dict(previous.checkpoint_snapshot),
    )
    session.add(retry)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409, detail="An ingestion run is already active for this source."
        ) from exc
    retry = await execute_sync(
        session,
        workspace_id,
        source,
        instance,
        retry,
        limit=None,
        batch_size=500,
        resume_checkpoint=previous.checkpoint_snapshot,
    )
    return {
        "data": _run_document(retry),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}/runs/{run_id}/batches")
async def list_batches(
    workspace_id: UUID,
    source_id: UUID,
    run_id: UUID,
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(IngestionRun).where(
            IngestionRun.id == run_id,
            IngestionRun.workspace_id == workspace_id,
            IngestionRun.data_source_id == source_id,
        )
    )
    if run is None:
        raise HTTPException(status_code=404, detail="Ingestion run not found")
    rows = (
        await session.scalars(
            select(IngestionBatch)
            .where(
                IngestionBatch.workspace_id == workspace_id,
                IngestionBatch.data_source_id == source_id,
                IngestionBatch.ingestion_run_id == run_id,
            )
            .order_by(IngestionBatch.created_at)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    return {
        "data": [
            {
                "id": str(row.id),
                "stream": row.stream_name,
                "record_count": row.record_count,
                "idempotency_key": row.idempotency_key,
                "raw_manifest_id": str(row.raw_manifest_id) if row.raw_manifest_id else None,
                "created_at": row.created_at.isoformat(),
            }
            for row in rows
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}/checkpoints")
async def list_checkpoints(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _load_source(session, workspace_id, source_id)
    rows = (
        await session.scalars(
            select(Checkpoint).where(
                Checkpoint.workspace_id == workspace_id,
                Checkpoint.data_source_id == source_id,
            )
        )
    ).all()
    return {
        "data": [
            {
                "stream": row.stream_name,
                "type": row.checkpoint_type,
                "value": row.checkpoint_value,
                "version": row.version,
                "committed_at": row.committed_at.isoformat(),
            }
            for row in rows
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{source_id}/files")
async def list_raw_files(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _load_source(session, workspace_id, source_id)
    rows = (
        await session.scalars(
            select(RawObjectManifest)
            .where(
                RawObjectManifest.workspace_id == workspace_id,
                RawObjectManifest.data_source_id == source_id,
            )
            .order_by(RawObjectManifest.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    return {
        "data": [
            {
                "id": str(row.id),
                "object_key": row.object_key,
                "storage_backend": row.storage_backend,
                "content_type": row.content_type,
                "byte_size": row.byte_size,
                "checksum_sha256": row.checksum_sha256,
                "record_count": row.record_count,
                "created_at": row.created_at.isoformat(),
            }
            for row in rows
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/{source_id}/webhook", status_code=202)
async def receive_webhook(
    workspace_id: UUID,
    source_id: UUID,
    request: Request,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=255),
    signature: str = Header(alias="X-Webhook-Signature", min_length=1, max_length=128),
    _context: WorkspaceContext = Depends(require_workspace_permission("data_sources.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source, connector = await _load_source(session, workspace_id, source_id)
    if connector.key != "webhooks":
        raise HTTPException(status_code=422, detail="The data source is not a webhook connector.")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > MAX_WEBHOOK_BYTES:
            raise HTTPException(status_code=413, detail="Webhook payload exceeds the 1 MiB limit.")
    try:
        payload: object = json.loads(body)
        records = webhook_records(payload)
    except (json.JSONDecodeError, ConnectorError) as exc:
        raise HTTPException(
            status_code=400, detail="Webhook payload must be valid JSON objects."
        ) from exc
    digest = hashlib.sha256(body).hexdigest()
    credential = await resolve_credential(session, workspace_id, source.credential_id)
    secret = credential.get("webhook_secret") or credential.get("token")
    if not isinstance(secret, str):
        raise HTTPException(status_code=409, detail="A webhook signing credential is required.")
    if not verify_webhook_signature(secret, bytes(body), signature):
        raise HTTPException(status_code=401, detail="Invalid webhook signature.")
    existing = await session.scalar(
        select(WebhookReceipt).where(
            WebhookReceipt.workspace_id == workspace_id,
            WebhookReceipt.data_source_id == source_id,
            WebhookReceipt.idempotency_key == idempotency_key,
        )
    )
    if existing is not None:
        if existing.payload_digest != digest:
            raise HTTPException(
                status_code=409, detail="Idempotency key was already used for another payload."
            )
        return {
            "data": {"accepted": True, "duplicate": True, "receipt_id": str(existing.id)},
            "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
        }
    registration = connector_registry.get(connector.key)
    try:
        webhook_connector = connector_registry.create(
            connector.key, source.configuration, credential
        )
    except ConnectorError as exc:
        raise _connector_error(exc) from exc
    run = IngestionRun(
        workspace_id=workspace_id,
        data_source_id=source.id,
        trigger_type="webhook",
        mode="incremental",
        status="running",
        started_at=datetime.now(UTC),
        checkpoint_snapshot={},
    )
    session.add(run)
    await session.flush()
    receipt_id = uuid4()
    now = datetime.now(UTC)
    receipt_insert = (
        pg_insert(WebhookReceipt)
        .values(
            id=receipt_id,
            workspace_id=workspace_id,
            data_source_id=source.id,
            idempotency_key=idempotency_key,
            payload_digest=digest,
            record_count=len(records),
            ingestion_run_id=run.id,
            status="accepted",
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(
            index_elements=[
                WebhookReceipt.workspace_id,
                WebhookReceipt.data_source_id,
                WebhookReceipt.idempotency_key,
            ]
        )
        .returning(WebhookReceipt.id)
    )
    inserted_receipt_id = await session.scalar(receipt_insert)
    if inserted_receipt_id is None:
        await session.rollback()
        existing = await session.scalar(
            select(WebhookReceipt).where(
                WebhookReceipt.workspace_id == workspace_id,
                WebhookReceipt.data_source_id == source_id,
                WebhookReceipt.idempotency_key == idempotency_key,
            )
        )
        if existing is None:
            raise HTTPException(status_code=409, detail="Webhook receipt could not be reserved.")
        if existing.payload_digest != digest:
            raise HTTPException(
                status_code=409, detail="Idempotency key was already used for another payload."
            )
        return {
            "data": {"accepted": True, "duplicate": True, "receipt_id": str(existing.id)},
            "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
        }
    receipt = await session.get(WebhookReceipt, receipt_id)
    if receipt is None:
        await session.rollback()
        raise HTTPException(status_code=500, detail="Webhook receipt could not be loaded.")
    stream_name = str(getattr(webhook_connector.config, "stream_name", "events"))
    try:
        sample: Mapping[str, object] | None = records[0] if records else None
        fields = tuple(
            FieldDefinition(str(name), _infer_type(value))
            for name, value in (sample.items() if sample is not None else ())
        )
        await persist_schema(
            session,
            workspace_id,
            source,
            (StreamDefinition(stream_name, fields),),
            commit=False,
        )
        run.status = "succeeded"
        run.completed_at = datetime.now(UTC)
        source.last_successful_sync_at = run.completed_at
        source.status = "active"
        await persist_batch(
            session,
            workspace_id,
            source,
            run,
            stream_name,
            ConnectorResult(records),
            idempotency_key=hashlib.sha256(f"{idempotency_key}:{digest}".encode()).hexdigest(),
            commit=False,
        )
        receipt.status = "accepted"
        from ....orchestration.outbox import enqueue_webhook_event

        await enqueue_webhook_event(
            session,
            workspace_id=workspace_id,
            source_id=source_id,
            payload={"records": list(records), "idempotency_key": idempotency_key},
        )
        enqueue_notification_event(
            session,
            workspace_id=workspace_id,
            event_type="ingestion.completed",
            aggregate_type="ingestion_run",
            aggregate_id=run.id,
        )
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    return {
        "data": {
            "accepted": True,
            "duplicate": False,
            "receipt_id": str(receipt.id),
            "records": len(records),
            "connector_status": registration.status,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


def _infer_type(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, dict):
        return "object"
    if isinstance(value, list):
        return "array"
    return "string"
