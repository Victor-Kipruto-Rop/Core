from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.credential_crypto import CredentialCryptoError, decrypt_credential_value
from ..models.auth import CredentialVersion
from ..models.connector import Connector, Credential, DataSource
from ..models.ingestion import (
    IngestionBatch,
    IngestionRun,
    RawObjectManifest,
    SchemaChangeEvent,
    SchemaVersion,
    SourceStream,
)
from ..models.pipeline import Checkpoint
from ..notifications.engine import enqueue_notification_event
from ..storage.keys import bronze_batch_key
from .base import (
    BaseConnector,
    ConnectorError,
    ConnectorResult,
    ExtractContext,
    StreamDefinition,
)
from .registry import connector_registry
from .storage import get_raw_object_store

_SECRET_FIELD = re.compile(r"(?i)(password|secret|token|api[_-]?key|authorization)")


async def create_connector(
    session: AsyncSession,
    workspace_id: UUID,
    source: DataSource,
    connector: Connector,
) -> BaseConnector[Any]:
    if source.workspace_id != workspace_id:
        raise ConnectorError("WORKSPACE_MISMATCH", "The source does not belong to this workspace.")
    if _contains_inline_secret(source.configuration):
        raise ConnectorError(
            "INLINE_SECRET_REJECTED",
            "Credentials must be stored in a workspace credential, not connector configuration.",
        )
    credential = await resolve_credential(session, workspace_id, source.credential_id)
    return connector_registry.create(connector.key, source.configuration, credential)


async def resolve_credential(
    session: AsyncSession,
    workspace_id: UUID,
    credential_id: UUID | None,
) -> dict[str, Any]:
    if credential_id is None:
        return {}
    credential = await session.scalar(
        select(Credential).where(
            Credential.id == credential_id,
            Credential.workspace_id == workspace_id,
            Credential.status == "active",
        )
    )
    if credential is None:
        raise ConnectorError("CREDENTIAL_UNAVAILABLE", "The source credential is unavailable.")
    version = await session.scalar(
        select(CredentialVersion)
        .where(
            CredentialVersion.credential_id == credential.id,
            CredentialVersion.workspace_id == workspace_id,
            CredentialVersion.retired_at.is_(None),
        )
        .order_by(CredentialVersion.version_number.desc())
        .limit(1)
    )
    if version is None or not version.encrypted_payload:
        raise ConnectorError(
            "CREDENTIAL_UNAVAILABLE", "The source credential has no active secret."
        )
    try:
        cleartext = await decrypt_credential_value(
            version.encrypted_payload,
            version.encryption_key_version or "v1",
            workspace_id,
            credential.id,
        )
    except CredentialCryptoError as exc:
        raise ConnectorError(
            "CREDENTIAL_UNAVAILABLE", "The source credential could not be decrypted."
        ) from exc
    try:
        parsed: Any = json.loads(cleartext)
    except json.JSONDecodeError:
        parsed = None
    if isinstance(parsed, dict):
        return cast(dict[str, Any], parsed)
    kind = credential.credential_type.lower()
    if "password" in kind or kind in {"postgresql", "mysql", "mongodb"}:
        return {"password": cleartext}
    if kind in {"s3", "s3-compatible"}:
        try:
            values: Any = json.loads(cleartext)
        except json.JSONDecodeError as exc:
            raise ConnectorError(
                "CREDENTIAL_FORMAT_INVALID", "S3 credentials must be stored as a JSON key pair."
            ) from exc
        if not isinstance(values, dict):
            raise ConnectorError(
                "CREDENTIAL_FORMAT_INVALID", "S3 credentials must be a JSON key pair."
            )
        return cast(dict[str, Any], values)
    if "api" in kind or "bearer" in kind or "http" in kind or "webhook" in kind:
        key_name = "webhook_secret" if "webhook" in kind else "token"
        return {key_name: cleartext}
    return {"token": cleartext}


def _contains_inline_secret(value: object) -> bool:
    if isinstance(value, Mapping):
        mapping = cast(Mapping[str, object], value)
        return any(
            _SECRET_FIELD.search(key) or _contains_inline_secret(item)
            for key, item in mapping.items()
        )
    if isinstance(value, list):
        return any(_contains_inline_secret(item) for item in cast(list[object], value))
    return False


async def persist_schema(
    session: AsyncSession,
    workspace_id: UUID,
    source: DataSource,
    streams: tuple[StreamDefinition, ...],
    *,
    commit: bool = True,
) -> list[dict[str, object]]:
    now = datetime.now(UTC)
    response: list[dict[str, object]] = []
    for definition in streams:
        schema = definition.as_dict()
        fingerprint = hashlib.sha256(
            json.dumps(schema, sort_keys=True, separators=(",", ":"), default=str).encode()
        ).hexdigest()
        source_stream = await session.scalar(
            select(SourceStream).where(
                SourceStream.workspace_id == workspace_id,
                SourceStream.data_source_id == source.id,
                SourceStream.name == definition.name,
            )
        )
        if source_stream is None:
            source_stream = SourceStream(
                workspace_id=workspace_id,
                data_source_id=source.id,
                name=definition.name,
                cursor_field=definition.cursor_field,
                primary_key_fields=list(definition.primary_key),
                metadata_=dict(definition.metadata),
            )
            session.add(source_stream)
            await session.flush()
        else:
            source_stream.cursor_field = definition.cursor_field
            source_stream.primary_key_fields = list(definition.primary_key)
            source_stream.metadata_ = dict(definition.metadata)
        current = await session.scalar(
            select(SchemaVersion)
            .where(SchemaVersion.source_stream_id == source_stream.id)
            .order_by(SchemaVersion.version.desc())
            .limit(1)
        )
        if current is None or current.fingerprint != fingerprint:
            version = 1 if current is None else current.version + 1
            changes = _schema_diff(current.schema_definition if current else None, schema)
            session.add(
                SchemaVersion(
                    workspace_id=workspace_id,
                    data_source_id=source.id,
                    source_stream_id=source_stream.id,
                    version=version,
                    schema_definition=schema,
                    fingerprint=fingerprint,
                    detected_at=now,
                )
            )
            source_stream.latest_schema_version = version
            if current is not None:
                session.add(
                    SchemaChangeEvent(
                        workspace_id=workspace_id,
                        data_source_id=source.id,
                        source_stream_id=source_stream.id,
                        previous_version=current.version,
                        current_version=version,
                        change_type="changed",
                        changes=changes,
                    )
                )
                enqueue_notification_event(
                    session,
                    workspace_id=workspace_id,
                    event_type="catalog.schema_drift",
                    aggregate_type="source_stream",
                    aggregate_id=source_stream.id,
                )
            elif schema["fields"]:
                session.add(
                    SchemaChangeEvent(
                        workspace_id=workspace_id,
                        data_source_id=source.id,
                        source_stream_id=source_stream.id,
                        previous_version=None,
                        current_version=version,
                        change_type="created",
                        changes=changes,
                    )
                )
        response.append(schema)
    source.schema_metadata = {"streams": response, "discovered_at": now.isoformat()}
    if commit:
        await session.commit()
    return response


def _schema_diff(previous: object, current: dict[str, object]) -> list[dict[str, object]]:
    if not isinstance(previous, Mapping):
        return cast(list[dict[str, object]], [{"change": "schema_created"}])
    previous_mapping = cast(Mapping[str, object], previous)
    before = _schema_fields(previous_mapping.get("fields"))
    after = _schema_fields(current.get("fields"))
    changes: list[dict[str, object]] = [
        {"change": "field_added", "field": name} for name in after.keys() - before.keys()
    ]
    changes.extend(
        {"change": "field_removed", "field": name} for name in before.keys() - after.keys()
    )
    for name in before.keys() & after.keys():
        if before[name].get("data_type") != after[name].get("data_type"):
            changes.append(
                {
                    "change": "field_type_changed",
                    "field": name,
                    "from": before[name].get("data_type"),
                    "to": after[name].get("data_type"),
                }
            )
    return changes


def _schema_fields(value: object) -> dict[str, Mapping[str, object]]:
    if not isinstance(value, list):
        return {}
    fields: dict[str, Mapping[str, object]] = {}
    for raw_field in cast(list[object], value):
        if isinstance(raw_field, Mapping):
            field = cast(Mapping[str, object], raw_field)
            name = field.get("name")
            if isinstance(name, str):
                fields[name] = field
    return fields


async def execute_sync(
    session: AsyncSession,
    workspace_id: UUID,
    source: DataSource,
    connector: BaseConnector[Any],
    run: IngestionRun,
    *,
    limit: int | None,
    batch_size: int,
    resume_checkpoint: Mapping[str, Any] | None = None,
) -> IngestionRun:
    run.status = "running"
    run.started_at = datetime.now(UTC)
    await session.commit()
    try:
        await connector.test_connection()
        stream_definitions = await connector.discover()
        stream_name = stream_definitions[0].name if stream_definitions else "default"
        await persist_schema(session, workspace_id, source, stream_definitions)
        checkpoint_row = await session.scalar(
            select(Checkpoint).where(
                Checkpoint.workspace_id == workspace_id,
                Checkpoint.data_source_id == source.id,
                Checkpoint.stream_name == stream_name,
            )
        )
        checkpoint = dict(resume_checkpoint or {})
        if run.mode == "incremental" and not checkpoint and checkpoint_row is not None:
            checkpoint = dict(checkpoint_row.checkpoint_value)
        run.checkpoint_snapshot = checkpoint
        await session.commit()
        context = ExtractContext(
            stream=stream_name,
            checkpoint=checkpoint,
            limit=limit,
            batch_size=batch_size,
        )
        async for extracted in connector.extract(context):
            await session.refresh(run)
            if run.cancel_requested:
                raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
            if not extracted.records:
                continue
            await persist_batch(
                session,
                workspace_id,
                source,
                run,
                stream_name,
                extracted,
            )
        await session.refresh(run)
        run.status = "cancelled" if run.cancel_requested else "succeeded"
        run.completed_at = datetime.now(UTC)
        if run.status == "succeeded":
            source.status = "active"
            source.last_successful_sync_at = run.completed_at
            enqueue_notification_event(
                session,
                workspace_id=workspace_id,
                event_type="ingestion.completed",
                aggregate_type="ingestion_run",
                aggregate_id=run.id,
            )
        await session.commit()
    except ConnectorError as exc:
        await session.rollback()
        run = await session.get(IngestionRun, run.id) or run
        run.status = "cancelled" if exc.code == "CANCELLED" else "failed"
        run.error_code = exc.code
        run.error_summary = exc.message
        run.error_retryable = exc.retryable
        run.completed_at = datetime.now(UTC)
        if run.status == "failed":
            enqueue_notification_event(
                session,
                workspace_id=workspace_id,
                event_type="ingestion.failed",
                aggregate_type="ingestion_run",
                aggregate_id=run.id,
            )
        await session.commit()
    except Exception:
        await session.rollback()
        run = await session.get(IngestionRun, run.id) or run
        run.status = "failed"
        run.error_code = "INGESTION_FAILED"
        run.error_summary = "An unexpected ingestion error occurred."
        run.error_retryable = False
        run.completed_at = datetime.now(UTC)
        enqueue_notification_event(
            session,
            workspace_id=workspace_id,
            event_type="ingestion.failed",
            aggregate_type="ingestion_run",
            aggregate_id=run.id,
        )
        await session.commit()
    return run


async def persist_batch(
    session: AsyncSession,
    workspace_id: UUID,
    source: DataSource,
    run: IngestionRun,
    stream_name: str,
    extracted: ConnectorResult,
    *,
    idempotency_key: str | None = None,
    commit: bool = True,
) -> None:
    records: list[dict[str, object]] = [dict(record) for record in extracted.records]
    encoded = json.dumps(
        records, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str
    )
    records = cast(list[dict[str, object]], json.loads(encoded))
    digest = hashlib.sha256(encoded.encode("utf-8")).hexdigest()
    existing_batch = await session.scalar(
        select(IngestionBatch).where(
            IngestionBatch.workspace_id == workspace_id,
            IngestionBatch.data_source_id == source.id,
            IngestionBatch.idempotency_key == (idempotency_key or digest),
        )
    )
    if existing_batch is None:
        object_key = bronze_batch_key(workspace_id, source.id, run.id, digest)
        stored = await get_raw_object_store().put(object_key, encoded.encode("utf-8"))
        manifest = await session.scalar(
            select(RawObjectManifest).where(
                RawObjectManifest.workspace_id == workspace_id,
                RawObjectManifest.data_source_id == source.id,
                RawObjectManifest.object_key == object_key,
            )
        )
        if manifest is None:
            manifest_id = uuid4()
            now = datetime.now(UTC)
            manifest_insert = (
                pg_insert(RawObjectManifest)
                .values(
                    id=manifest_id,
                    workspace_id=workspace_id,
                    data_source_id=source.id,
                    ingestion_run_id=run.id,
                    object_key=stored.object_key,
                    storage_backend=stored.storage_backend,
                    content_type=stored.content_type,
                    byte_size=stored.byte_size,
                    checksum_sha256=stored.checksum_sha256,
                    record_count=len(records),
                    created_at=now,
                    updated_at=now,
                )
                .on_conflict_do_nothing(
                    index_elements=[
                        RawObjectManifest.workspace_id,
                        RawObjectManifest.data_source_id,
                        RawObjectManifest.object_key,
                    ]
                )
                .returning(RawObjectManifest.id)
            )
            inserted_manifest_id = await session.scalar(manifest_insert)
            if inserted_manifest_id is None:
                manifest = await session.scalar(
                    select(RawObjectManifest).where(
                        RawObjectManifest.workspace_id == workspace_id,
                        RawObjectManifest.data_source_id == source.id,
                        RawObjectManifest.object_key == object_key,
                    )
                )
                if manifest is None:
                    raise ConnectorError(
                        "RAW_MANIFEST_FAILED", "The raw object manifest could not be persisted."
                    )
                manifest_id = manifest.id
            else:
                manifest_id = inserted_manifest_id
        else:
            manifest_id = manifest.id
        batch_key = idempotency_key or digest
        now = datetime.now(UTC)
        batch_insert = (
            pg_insert(IngestionBatch)
            .values(
                id=uuid4(),
                workspace_id=workspace_id,
                data_source_id=source.id,
                ingestion_run_id=run.id,
                stream_name=stream_name,
                idempotency_key=batch_key,
                record_count=len(records),
                payload=records,
                raw_manifest_id=manifest_id,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(
                index_elements=[
                    IngestionBatch.workspace_id,
                    IngestionBatch.data_source_id,
                    IngestionBatch.idempotency_key,
                ]
            )
            .returning(IngestionBatch.id)
        )
        inserted_batch_id = await session.scalar(batch_insert)
        if inserted_batch_id is not None:
            run.records_extracted += len(records)
            run.batches_written += 1
    now = datetime.now(UTC)
    checkpoint_insert = (
        pg_insert(Checkpoint)
        .values(
            id=uuid4(),
            workspace_id=workspace_id,
            data_source_id=source.id,
            stream_name=stream_name,
            checkpoint_type="cursor" if extracted.next_checkpoint else "offset",
            checkpoint_value=dict(extracted.next_checkpoint),
            version=1,
            committed_at=now,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_update(
            constraint="uq_checkpoint_source_stream",
            set_={
                "checkpoint_type": "cursor" if extracted.next_checkpoint else "offset",
                "checkpoint_value": dict(extracted.next_checkpoint),
                "version": Checkpoint.version + 1,
                "committed_at": now,
                "updated_at": now,
            },
        )
    )
    await session.execute(checkpoint_insert)
    run.checkpoint_snapshot = dict(extracted.next_checkpoint)
    if commit:
        await session.commit()
