from __future__ import annotations

import io
import json
from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog, OutboxEvent
from ....models.dataset import Dataset, DatasetVersion
from ....models.processing import ProcessingRun, QuarantineRecord
from ....notifications.engine import enqueue_notification_event
from ....processing.contracts import QualityRule, TransformationContract
from ....processing.profiling import profile_records
from ....processing.runtime import process_records
from ....processing.schema import infer_record_schema

# Pydantic payload JSON lists are validated at runtime by processing contracts.
# pyright: reportUnknownVariableType=false, reportUnnecessaryCast=false

router = APIRouter(prefix="/workspaces/{workspace_id}/processing", tags=["processing"])


class ProcessingRunCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    records: list[dict[str, object]] = Field(min_length=1, max_length=100_000)
    operations: list[dict[str, object]] = Field(default_factory=list, max_length=100)
    rules: list[dict[str, object]] = Field(default_factory=list, max_length=100)


@router.post("/runs", status_code=201)
async def create_processing_run(
    workspace_id: UUID,
    payload: ProcessingRunCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    try:
        operations = cast(list[dict[str, object]], payload.operations)
        raw_rules = cast(list[dict[str, object]], payload.rules)
        contract = TransformationContract(operations=operations)
        rules = [QualityRule.model_validate(rule) for rule in raw_rules]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    run = ProcessingRun(
        workspace_id=workspace_id,
        name=payload.name,
        status="running",
        transform_contract={
            "schema_version": 1,
            "operations": payload.operations,
        },
        quality_rules=[rule.model_dump(mode="json") for rule in rules],
        input_record_count=len(payload.records),
        valid_record_count=0,
        quarantine_record_count=0,
        quality_errors=[],
    )
    session.add(run)
    await session.flush()

    try:
        result = process_records(payload.records, contract=contract, rules=rules)
        schema_definition = infer_record_schema(result.valid_records)
        profile_summary = profile_records(result.valid_records)
        valid_bytes = json.dumps(
            result.valid_records,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        ).encode("utf-8")
        parquet_buffer = io.BytesIO()
        import pyarrow as pa
        import pyarrow.parquet as pq

        try:
            pa_module = cast(Any, pa)
            pq_module = cast(Any, pq)
            pq_module.write_table(
                pa_module.Table.from_pylist(result.valid_records),
                parquet_buffer,
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(
                status_code=422,
                detail="Valid records could not be converted to Parquet",
            ) from exc
        silver_bytes = parquet_buffer.getvalue()
        quarantine_bytes = json.dumps(
            result.quarantine_records,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        ).encode("utf-8")

        output_key = f"processing/{workspace_id}/{run.id}/valid.json"
        silver_key = f"processing/{workspace_id}/{run.id}/valid.parquet"
        quarantine_key = f"processing/{workspace_id}/{run.id}/quarantine.json"
        from ....connectors.storage import LocalRawObjectStore

        store = LocalRawObjectStore()
        await store.put(output_key, valid_bytes, "application/json")
        silver_object = await store.put(silver_key, silver_bytes, "application/vnd.apache.parquet")
        quarantine_object = await store.put(
            quarantine_key,
            quarantine_bytes,
            "application/json",
        )

        dataset = await session.scalar(
            select(Dataset).where(
                Dataset.workspace_id == workspace_id,
                Dataset.name == payload.name,
            )
        )
        if dataset is None:
            dataset = Dataset(
                workspace_id=workspace_id,
                name=payload.name,
                dataset_type="tabular",
                storage_layer="local",
                storage_uri=silver_object.object_key,
                schema_definition=schema_definition,
                record_count=result.valid_record_count,
                size_bytes=silver_object.byte_size,
                classification="internal",
                status="ready",
            )
            session.add(dataset)
            await session.flush()
        else:
            dataset.storage_uri = silver_object.object_key
            dataset.schema_definition = schema_definition
            dataset.record_count = result.valid_record_count
            dataset.size_bytes = silver_object.byte_size
            dataset.status = "ready"

        next_version = (
            int(
                (
                    await session.scalar(
                        select(func.max(DatasetVersion.version_number)).where(
                            DatasetVersion.dataset_id == dataset.id,
                            DatasetVersion.workspace_id == workspace_id,
                        )
                    )
                )
                or 0
            )
            + 1
        )
        manifest_key = f"processing/{workspace_id}/{run.id}/manifest.json"
        manifest_content = json.dumps(
            {
                "schema_version": 1,
                "workspace_id": str(workspace_id),
                "dataset_id": str(dataset.id),
                "version_number": next_version,
                "storage_layer": "silver",
                "record_count": result.valid_record_count,
                "objects": [
                    {
                        "role": "silver",
                        "key": silver_object.object_key,
                        "size_bytes": silver_object.byte_size,
                        "checksum_sha256": silver_object.checksum_sha256,
                    },
                    {
                        "role": "quarantine",
                        "key": quarantine_object.object_key,
                        "size_bytes": quarantine_object.byte_size,
                        "checksum_sha256": quarantine_object.checksum_sha256,
                    },
                ],
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        manifest_object = await store.put(manifest_key, manifest_content, "application/json")
        if not await store.verify(manifest_key, manifest_object.checksum_sha256):
            raise HTTPException(status_code=503, detail="Dataset manifest verification failed")
        dataset_version = DatasetVersion(
            workspace_id=workspace_id,
            dataset_id=dataset.id,
            version_number=next_version,
            storage_uri=silver_object.object_key,
            schema_definition=schema_definition,
            profile_summary=profile_summary,
            checksum=silver_object.checksum_sha256,
            record_count=result.valid_record_count,
            size_bytes=silver_object.byte_size,
            storage_layer="silver",
            publication_status="COMMITTED",
            manifest_reference=manifest_object.object_key,
            object_count=1,
            physical_size_bytes=silver_object.byte_size,
            integrity_status="verified",
        )
        session.add(dataset_version)

        run.dataset_id = dataset.id
        run.status = "completed"
        run.valid_record_count = result.valid_record_count
        run.quarantine_record_count = result.quarantined_record_count
        run.output_uri = silver_object.object_key
        run.quarantine_uri = quarantine_object.object_key
        run.output_checksum = result.output_checksum
        run.quality_errors = result.quality_errors
        run.completed_at = datetime.now(UTC)
        for quarantine_record in result.quarantine_records:
            quarantine = quarantine_record["_quarantine"]
            if not isinstance(quarantine, dict):
                continue
            quarantine_mapping = cast(dict[str, object], quarantine)
            session.add(
                QuarantineRecord(
                    workspace_id=workspace_id,
                    processing_run_id=run.id,
                    source_record_index=int(str(quarantine_mapping["source_record_index"]))
                    if isinstance(
                        quarantine_mapping["source_record_index"],
                        (str, int),
                    )
                    else 0,
                    failed_rules=[
                        str(value)
                        for value in cast(
                            list[object],
                            quarantine_mapping["failed_rules"],
                        )
                    ],
                    record_payload={
                        key: value
                        for key, value in quarantine_record.items()
                        if key != "_quarantine"
                    },
                )
            )
        session.add(
            AuditLog(
                workspace_id=workspace_id,
                actor_id=context.membership.user_id if context.membership else None,
                actor_type=context.principal.principal_type,
                action="processing.completed",
                resource_type="processing_run",
                resource_id=run.id,
                outcome="success",
                request_id=context.correlation_id,
                change_summary=(
                    f"Processed {result.valid_record_count} valid records and "
                    f"quarantined {result.quarantined_record_count}"
                ),
                metadata_={
                    "dataset_id": str(dataset.id),
                    "valid_record_count": result.valid_record_count,
                    "quarantine_record_count": result.quarantined_record_count,
                },
                created_at=datetime.now(UTC),
            )
        )
        session.add(
            OutboxEvent(
                workspace_id=workspace_id,
                event_type="processing.completed",
                aggregate_type="processing_run",
                aggregate_id=run.id,
                payload={
                    "processing_run_id": str(run.id),
                    "dataset_id": str(dataset.id),
                    "valid_record_count": result.valid_record_count,
                    "quarantine_record_count": result.quarantined_record_count,
                },
                status="pending",
                attempt_count=0,
                available_at=datetime.now(UTC),
            )
        )
        enqueue_notification_event(
            session,
            workspace_id=workspace_id,
            event_type="catalog.profile_completed",
            aggregate_type="processing_run",
            aggregate_id=run.id,
        )
        if result.quarantined_record_count > 0:
            enqueue_notification_event(
                session,
                workspace_id=workspace_id,
                event_type="quality.degraded",
                aggregate_type="processing_run",
                aggregate_id=run.id,
            )
        await session.commit()
    except Exception as exc:
        await session.rollback()
        run.status = "failed"
        run.error_code = "PROCESSING_FAILED"
        run.error_summary = str(exc)[:2000]
        run.completed_at = datetime.now(UTC)
        session.add(run)
        session.add(
            OutboxEvent(
                workspace_id=workspace_id,
                event_type="processing.failed",
                aggregate_type="processing_run",
                aggregate_id=run.id,
                payload={"processing_run_id": str(run.id), "error_code": run.error_code},
                status="pending",
                attempt_count=0,
                available_at=run.completed_at,
            )
        )
        await session.commit()
        raise

    return {
        "data": {
            "id": str(run.id),
            "name": run.name,
            "status": run.status,
            "dataset_id": str(run.dataset_id),
            "input_record_count": run.input_record_count,
            "valid_record_count": run.valid_record_count,
            "quarantine_record_count": run.quarantine_record_count,
            "output_uri": run.output_uri,
            "quarantine_uri": run.quarantine_uri,
            "output_checksum": run.output_checksum,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/runs")
async def list_processing_runs(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    result = await session.execute(
        select(ProcessingRun)
        .where(ProcessingRun.workspace_id == workspace_id)
        .order_by(ProcessingRun.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = list(result.scalars())
    total = int(
        await session.scalar(
            select(func.count())
            .select_from(ProcessingRun)
            .where(ProcessingRun.workspace_id == workspace_id)
        )
        or 0
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "name": row.name,
                "status": row.status,
                "dataset_id": str(row.dataset_id) if row.dataset_id else None,
                "input_record_count": row.input_record_count,
                "valid_record_count": row.valid_record_count,
                "quarantine_record_count": row.quarantine_record_count,
                "output_checksum": row.output_checksum,
                "created_at": row.created_at.isoformat(),
                "completed_at": row.completed_at.isoformat() if row.completed_at else None,
            }
            for row in rows
        ],
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/runs/{run_id}/quarantine")
async def list_quarantine_records(
    workspace_id: UUID,
    run_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    run = await session.scalar(
        select(ProcessingRun).where(
            ProcessingRun.id == run_id,
            ProcessingRun.workspace_id == workspace_id,
        )
    )
    if run is None:
        raise HTTPException(status_code=404, detail="Processing run not found")
    rows = list(
        (
            await session.execute(
                select(QuarantineRecord)
                .where(
                    QuarantineRecord.workspace_id == workspace_id,
                    QuarantineRecord.processing_run_id == run_id,
                )
                .order_by(QuarantineRecord.source_record_index)
            )
        ).scalars()
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "source_record_index": row.source_record_index,
                "failed_rules": row.failed_rules,
                "record_payload": row.record_payload,
                "created_at": row.created_at.isoformat(),
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }
