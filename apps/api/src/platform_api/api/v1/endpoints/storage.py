"""Workspace-scoped storage connection metadata and live bucket checks."""

from __future__ import annotations

import base64
import csv
import hashlib
import io
import json
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from urllib.parse import quote, urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from platform_shared import get_settings
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....connectors.base import ConnectorError
from ....connectors.runtime import resolve_credential
from ....connectors.security import validate_remote_url
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.connector import Credential
from ....models.dataset import Dataset, DatasetVersion
from ....models.storage import (
    StorageConnection,
    StorageExport,
    StorageLegalHold,
    StorageObject,
    StorageQuotaReservation,
    StorageReconciliationRun,
    StorageRetentionPolicy,
    StorageUploadPart,
    StorageUploadSession,
)
from ....storage.keys import StorageLayer, managed_object_key
from ....storage.providers import (
    ProviderKey,
    StorageConfigurationError,
    StorageConnectionError,
    abort_multipart_upload,
    complete_multipart_upload,
    create_multipart_upload,
    delete_storage_object,
    generate_download_url,
    open_storage_object_stream,
    probe_storage_bucket,
    put_storage_object,
    read_storage_object,
    resolve_storage_credentials,
    upload_multipart_part,
    verify_storage_object,
)

router = APIRouter(prefix="/workspaces/{workspace_id}/storage/connections", tags=["storage"])
SUPPORTED_PROVIDERS = frozenset({"minio", "aws_s3", "cloudflare_r2"})


class StorageConnectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=255)
    provider: str = Field(min_length=1, max_length=32)
    endpoint: str | None = Field(default=None, max_length=2048)
    region: str | None = Field(default=None, max_length=64)
    bucket: str = Field(min_length=1, max_length=255)
    base_prefix: str = Field(default="", max_length=1024)
    credential_id: UUID | None = None


def _document(row: StorageConnection) -> dict[str, object]:
    return {
        "id": str(row.id),
        "workspace_id": str(row.workspace_id),
        "name": row.name,
        "provider": row.provider,
        "endpoint": row.endpoint,
        "region": row.region,
        "bucket": row.bucket,
        "base_prefix": row.base_prefix,
        "credential_id": str(row.credential_id) if row.credential_id else None,
        "status": row.status,
        "health_status": row.health_status,
        "last_tested_at": row.last_tested_at.isoformat() if row.last_tested_at else None,
        "read_enabled": row.read_enabled,
        "write_enabled": row.write_enabled,
        "is_default": row.is_default,
        "configuration_version": row.configuration_version,
    }


def _require_workspace_object_key(object_key: str, workspace_id: UUID) -> None:
    if not object_key.startswith(f"workspaces/{workspace_id}/"):
        raise HTTPException(status_code=409, detail="Storage object has an invalid workspace key")


@router.get("")
async def list_storage_connections(
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(StorageConnection)
                .where(StorageConnection.workspace_id == context.workspace.id)
                .order_by(StorageConnection.created_at.desc())
            )
        ).scalars()
    )
    return {
        "data": [_document(row) for row in rows],
        "meta": {"request_id": context.correlation_id},
    }


@router.post("", status_code=201)
async def create_storage_connection(
    payload: StorageConnectionCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if payload.provider not in SUPPORTED_PROVIDERS:
        raise HTTPException(status_code=422, detail="Unsupported storage provider")
    if payload.base_prefix.startswith("/") or ".." in payload.base_prefix.split("/"):
        raise HTTPException(status_code=422, detail="Invalid storage base prefix")
    if payload.provider == "cloudflare_r2" and payload.credential_id is None:
        raise HTTPException(status_code=422, detail="R2 requires a workspace credential")
    if payload.credential_id is not None:
        if "credentials.use" not in context.permissions:
            raise HTTPException(status_code=403, detail="Credential use permission required")
        credential = await session.scalar(
            select(Credential).where(
                Credential.id == payload.credential_id,
                Credential.workspace_id == context.workspace.id,
                Credential.status == "active",
            )
        )
        if credential is None:
            raise HTTPException(status_code=404, detail="Storage credential not found")
    try:
        resolve_storage_credentials(
            provider=cast(ProviderKey, payload.provider),
            endpoint=payload.endpoint,
            region=payload.region,
            bucket=payload.bucket,
            credential={},
            require_credentials=False,
        )
    except StorageConfigurationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    existing = await session.scalar(
        select(StorageConnection).where(
            StorageConnection.workspace_id == context.workspace.id,
            StorageConnection.name == payload.name,
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="Storage connection name already exists")
    row = StorageConnection(
        workspace_id=context.workspace.id,
        **payload.model_dump(),
        status="configured",
        health_status="unknown",
        is_default=False,
        configuration_version=1,
    )
    session.add(row)
    await session.flush()
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="storage.connection.created",
            resource_type="storage_connection",
            resource_id=row.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary=f"Storage connection {row.name} created",
            metadata_={"provider": row.provider, "bucket": row.bucket},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(row)
    return {"data": _document(row), "meta": {"request_id": context.correlation_id}}


@router.get("/{connection_id}")
async def get_storage_connection(
    connection_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await _connection(session, context.workspace.id, connection_id)
    return {"data": _document(row), "meta": {"request_id": context.correlation_id}}


async def _connection(
    session: AsyncSession, workspace_id: UUID, connection_id: UUID
) -> StorageConnection:
    row = await session.scalar(
        select(StorageConnection).where(
            StorageConnection.id == connection_id,
            StorageConnection.workspace_id == workspace_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage connection not found")
    return row


@router.post("/{connection_id}/test")
async def test_storage_connection(
    connection_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await _connection(session, context.workspace.id, connection_id)
    if row.credential_id is not None and "credentials.use" not in context.permissions:
        raise HTTPException(status_code=403, detail="Credential use permission required")
    try:
        credential = await resolve_credential(session, context.workspace.id, row.credential_id)
        settings = resolve_storage_credentials(
            provider=cast(ProviderKey, row.provider),
            endpoint=row.endpoint,
            region=row.region,
            bucket=row.bucket,
            credential=credential,
        )
        if settings.endpoint:
            await validate_remote_url(
                settings.endpoint,
                allow_private=(
                    settings.provider == "minio"
                    and urlsplit(settings.endpoint).hostname in {"minio", "localhost", "127.0.0.1"}
                ),
            )
        await probe_storage_bucket(settings)
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        row.health_status = "unhealthy"
        row.last_tested_at = datetime.now(UTC)
        await session.commit()
        raise HTTPException(status_code=503, detail="Storage connection test failed") from exc
    row.health_status = "healthy"
    row.last_tested_at = datetime.now(UTC)
    await session.commit()
    return {
        "data": {"connection_id": str(row.id), "health_status": row.health_status},
        "meta": {"request_id": context.correlation_id},
    }


class StorageConnectionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=255)
    endpoint: str | None = Field(default=None, max_length=2048)
    region: str | None = Field(default=None, max_length=64)
    bucket: str | None = Field(default=None, min_length=1, max_length=255)
    base_prefix: str | None = Field(default=None, max_length=1024)
    credential_id: UUID | None = None
    is_default: bool | None = None


@router.patch("/{connection_id}")
async def update_storage_connection(
    connection_id: UUID,
    payload: StorageConnectionUpdate,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await _connection(session, context.workspace.id, connection_id)
    values = payload.model_dump(exclude_unset=True)
    if "base_prefix" in values:
        prefix = values["base_prefix"]
        if isinstance(prefix, str) and (prefix.startswith("/") or ".." in prefix.split("/")):
            raise HTTPException(status_code=422, detail="Invalid storage base prefix")
    location_fields = {"endpoint", "region", "bucket", "base_prefix"}
    if any(field in values and values[field] != getattr(row, field) for field in location_fields):
        referenced_object = await session.scalar(
            select(StorageObject.id).where(
                StorageObject.connection_id == connection_id,
                StorageObject.deleted_at.is_(None),
            )
        )
        referenced_version = await session.scalar(
            select(DatasetVersion.id).where(
                DatasetVersion.storage_connection_id == connection_id,
                DatasetVersion.publication_status != "DELETED",
            )
        )
        if referenced_object is not None or referenced_version is not None:
            raise HTTPException(
                status_code=409,
                detail="Storage location cannot change while objects or versions reference it",
            )
    if payload.name is not None:
        duplicate = await session.scalar(
            select(StorageConnection).where(
                StorageConnection.workspace_id == context.workspace.id,
                StorageConnection.name == payload.name,
                StorageConnection.id != connection_id,
            )
        )
        if duplicate is not None:
            raise HTTPException(status_code=409, detail="Storage connection name already exists")
    if payload.credential_id is not None:
        if "credentials.use" not in context.permissions:
            raise HTTPException(status_code=403, detail="Credential use permission required")
        credential = await session.scalar(
            select(Credential).where(
                Credential.id == payload.credential_id,
                Credential.workspace_id == context.workspace.id,
                Credential.status == "active",
            )
        )
        if credential is None:
            raise HTTPException(status_code=404, detail="Storage credential not found")
    if payload.is_default is True:
        defaults = list(
            (
                await session.execute(
                    select(StorageConnection).where(
                        StorageConnection.workspace_id == context.workspace.id,
                        StorageConnection.is_default.is_(True),
                        StorageConnection.id != connection_id,
                    )
                )
            ).scalars()
        )
        for default in defaults:
            default.is_default = False
    for field, value in values.items():
        setattr(row, field, value)
    row.configuration_version += 1
    row.health_status = "unknown"
    await session.commit()
    await session.refresh(row)
    return {"data": _document(row), "meta": {"request_id": context.correlation_id}}


@router.delete("/{connection_id}", status_code=204)
async def delete_storage_connection(
    connection_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    row = await _connection(session, context.workspace.id, connection_id)
    referenced_object = await session.scalar(
        select(StorageObject.id).where(
            StorageObject.connection_id == connection_id,
            StorageObject.deleted_at.is_(None),
        )
    )
    referenced_version = await session.scalar(
        select(DatasetVersion.id).where(
            DatasetVersion.storage_connection_id == connection_id,
            DatasetVersion.publication_status != "DELETED",
        )
    )
    if referenced_object is not None or referenced_version is not None:
        raise HTTPException(
            status_code=409,
            detail=(
                "Storage connection cannot be removed while objects or dataset "
                "versions reference it"
            ),
        )
    row.status = "removed"
    await session.commit()


storage_router = APIRouter(prefix="/workspaces/{workspace_id}/storage", tags=["storage"])


@storage_router.get("/overview")
async def storage_overview(
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    used_bytes = int(
        await session.scalar(
            select(func.coalesce(func.sum(StorageObject.byte_size), 0)).where(
                StorageObject.workspace_id == context.workspace.id,
                StorageObject.deleted_at.is_(None),
                StorageObject.status == "committed",
            )
        )
        or 0
    )
    reserved_bytes = int(
        await session.scalar(
            select(func.coalesce(func.sum(StorageQuotaReservation.reserved_bytes), 0)).where(
                StorageQuotaReservation.workspace_id == context.workspace.id,
                StorageQuotaReservation.status == "reserved",
                StorageQuotaReservation.expires_at > datetime.now(UTC),
            )
        )
        or 0
    )
    object_count = int(
        await session.scalar(
            select(func.count(StorageObject.id)).where(
                StorageObject.workspace_id == context.workspace.id,
                StorageObject.deleted_at.is_(None),
            )
        )
        or 0
    )
    connections = int(
        await session.scalar(
            select(func.count(StorageConnection.id)).where(
                StorageConnection.workspace_id == context.workspace.id,
                StorageConnection.status != "removed",
            )
        )
        or 0
    )
    max_bytes = get_settings().storage_max_workspace_bytes
    return {
        "data": {
            "used_bytes": used_bytes,
            "reserved_bytes": reserved_bytes,
            "available_bytes": max(0, max_bytes - used_bytes - reserved_bytes),
            "quota_bytes": max_bytes,
            "object_count": object_count,
            "connection_count": connections,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.get("/objects")
async def list_storage_objects(
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    result = await session.execute(
        select(StorageObject)
        .where(
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
        )
        .order_by(StorageObject.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = list(result.scalars())
    total = int(
        await session.scalar(
            select(func.count())
            .select_from(StorageObject)
            .where(
                StorageObject.workspace_id == context.workspace.id,
                StorageObject.deleted_at.is_(None),
            )
        )
        or 0
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "connection_id": str(row.connection_id),
                "object_key": row.object_key,
                "storage_layer": row.storage_layer,
                "content_type": row.content_type,
                "byte_size": row.byte_size,
                "checksum_sha256": row.checksum_sha256,
                "status": row.status,
                "created_at": row.created_at.isoformat(),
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


class StorageObjectUpload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connection_id: UUID
    layer: str = Field(
        pattern=r"^(bronze|silver|gold|quarantine|documents|exports|artifacts|temporary)$"
    )
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(default="application/octet-stream", max_length=255)
    content_base64: str = Field(min_length=1, max_length=7_000_000)
    idempotency_key: str = Field(min_length=1, max_length=255)
    external_embedding_allowed: bool = False
    external_llm_allowed: bool = False


@storage_router.post("/uploads", status_code=201)
async def create_storage_upload(
    payload: StorageObjectUpload,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    try:
        content = base64.b64decode(payload.content_base64, validate=True)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="content_base64 is not valid base64") from exc
    settings_model = get_settings()
    if len(content) > min(settings_model.storage_max_upload_bytes, 5 * 1024 * 1024):
        raise HTTPException(status_code=413, detail="Upload exceeds the maximum object size")
    if payload.layer not in {"bronze", "documents", "artifacts"}:
        raise HTTPException(
            status_code=422,
            detail="Direct uploads are limited to Bronze, documents, and artifacts",
        )
    connection = await _connection(session, context.workspace.id, payload.connection_id)
    if not connection.write_enabled or connection.status != "configured":
        raise HTTPException(status_code=409, detail="Storage connection is not writable")

    existing_reservation = await session.scalar(
        select(StorageQuotaReservation).where(
            StorageQuotaReservation.workspace_id == context.workspace.id,
            StorageQuotaReservation.operation_idempotency_key == payload.idempotency_key,
        )
    )
    if existing_reservation is not None:
        raise HTTPException(status_code=409, detail="Upload idempotency key already used")
    committed = int(
        await session.scalar(
            select(func.coalesce(func.sum(StorageObject.byte_size), 0)).where(
                StorageObject.workspace_id == context.workspace.id,
                StorageObject.deleted_at.is_(None),
                StorageObject.status == "committed",
            )
        )
        or 0
    )
    reserved = int(
        await session.scalar(
            select(func.coalesce(func.sum(StorageQuotaReservation.reserved_bytes), 0)).where(
                StorageQuotaReservation.workspace_id == context.workspace.id,
                StorageQuotaReservation.status == "reserved",
                StorageQuotaReservation.expires_at > datetime.now(UTC),
            )
        )
        or 0
    )
    if committed + reserved + len(content) > settings_model.storage_max_workspace_bytes:
        raise HTTPException(status_code=409, detail="Workspace storage quota exceeded")

    reservation = StorageQuotaReservation(
        workspace_id=context.workspace.id,
        operation_idempotency_key=payload.idempotency_key,
        reserved_bytes=len(content),
        status="reserved",
        expires_at=datetime.now(UTC) + timedelta(hours=1),
    )
    session.add(reservation)
    await session.flush()

    checksum = hashlib.sha256(content).hexdigest()
    object_key = managed_object_key(
        context.workspace.id,
        cast(StorageLayer, payload.layer),
        reservation.id,
        payload.filename,
        checksum,
    )
    try:
        credential = await resolve_credential(
            session, context.workspace.id, connection.credential_id
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        written = await put_storage_object(
            provider_settings,
            object_key,
            content,
            payload.content_type,
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        reservation.status = "released"
        reservation.released_at = datetime.now(UTC)
        await session.commit()
        raise HTTPException(status_code=503, detail="Storage object upload failed") from exc

    row = StorageObject(
        workspace_id=context.workspace.id,
        connection_id=connection.id,
        object_key=written.object_key,
        storage_layer=payload.layer,
        content_type=written.content_type,
        byte_size=written.byte_size,
        checksum_sha256=written.checksum_sha256,
        status="committed",
        metadata_={
            "external_embedding_allowed": payload.external_embedding_allowed,
            "external_llm_allowed": payload.external_llm_allowed,
        },
    )
    session.add(row)
    await session.flush()
    reservation.status = "committed"
    reservation.released_at = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="storage.object.uploaded",
            resource_type="storage_object",
            resource_id=row.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary=f"Uploaded {row.object_key}",
            metadata_={
                "byte_size": row.byte_size,
                "storage_layer": row.storage_layer,
                "external_embedding_allowed": payload.external_embedding_allowed,
                "external_llm_allowed": payload.external_llm_allowed,
            },
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "object_key": row.object_key,
            "checksum_sha256": row.checksum_sha256,
            "byte_size": row.byte_size,
        },
        "meta": {"request_id": context.correlation_id},
    }


class MultipartUploadCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connection_id: UUID
    layer: str = Field(
        pattern=r"^(bronze|silver|gold|quarantine|documents|exports|artifacts|temporary)$"
    )
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(default="application/octet-stream", max_length=255)
    expected_size_bytes: int = Field(ge=1, le=1073741824)


@storage_router.post("/uploads/multipart", status_code=201)
async def initialize_multipart_upload(
    payload: MultipartUploadCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if payload.expected_size_bytes > get_settings().storage_max_upload_bytes:
        raise HTTPException(status_code=413, detail="Upload exceeds the maximum object size")
    connection = await _connection(session, context.workspace.id, payload.connection_id)
    if not connection.write_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not writable")
    row = StorageUploadSession(
        workspace_id=context.workspace.id,
        connection_id=connection.id,
        object_key=managed_object_key(
            context.workspace.id,
            cast(StorageLayer, payload.layer),
            context.membership.user_id if context.membership else UUID(int=0),
            payload.filename,
        ),
        content_type=payload.content_type,
        expected_size_bytes=payload.expected_size_bytes,
        status="initializing",
        expires_at=datetime.now(UTC) + timedelta(hours=24),
    )
    session.add(row)
    await session.flush()
    try:
        credential = await resolve_credential(
            session,
            context.workspace.id,
            connection.credential_id,
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        upload_id = await create_multipart_upload(
            provider_settings,
            row.object_key,
            payload.content_type,
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        row.status = "failed"
        await session.commit()
        raise HTTPException(
            status_code=503,
            detail="Multipart upload could not be initialized",
        ) from exc
    row.upload_id = upload_id
    row.status = "pending"
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "upload_id": row.upload_id,
            "object_key": row.object_key,
            "status": row.status,
            "expires_at": row.expires_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


class MultipartUploadPart(BaseModel):
    model_config = ConfigDict(extra="forbid")

    part_number: int = Field(ge=1, le=10000)
    content_base64: str = Field(min_length=1)


@storage_router.post("/uploads/{upload_id}/parts")
async def upload_multipart_part_route(
    upload_id: UUID,
    payload: MultipartUploadPart,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(StorageUploadSession).where(
            StorageUploadSession.id == upload_id,
            StorageUploadSession.workspace_id == context.workspace.id,
            StorageUploadSession.status == "pending",
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Multipart upload not found")
    if row.expires_at <= datetime.now(UTC):
        raise HTTPException(status_code=409, detail="Multipart upload has expired")
    try:
        content = base64.b64decode(payload.content_base64, validate=True)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="content_base64 is not valid base64") from exc
    connection = await _connection(session, context.workspace.id, row.connection_id)
    try:
        credential = await resolve_credential(
            session,
            context.workspace.id,
            connection.credential_id,
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        if row.upload_id is None:
            raise StorageConnectionError("Multipart upload ID is unavailable")
        etag = await upload_multipart_part(
            provider_settings,
            row.object_key,
            row.upload_id,
            payload.part_number,
            content,
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Multipart part upload failed") from exc
    checksum = hashlib.sha256(content).hexdigest()
    part = StorageUploadPart(
        workspace_id=context.workspace.id,
        upload_session_id=row.id,
        part_number=payload.part_number,
        checksum_sha256=checksum,
        byte_size=len(content),
        etag=etag,
    )
    session.add(part)
    row.uploaded_size_bytes += len(content)
    await session.commit()
    await session.refresh(part)
    return {
        "data": {
            "id": str(part.id),
            "part_number": part.part_number,
            "etag": part.etag,
            "byte_size": part.byte_size,
        },
        "meta": {"request_id": context.correlation_id},
    }


class MultipartUploadComplete(BaseModel):
    model_config = ConfigDict(extra="forbid")

    checksum_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


@storage_router.post("/uploads/{upload_id}/complete")
async def complete_multipart_upload_route(
    upload_id: UUID,
    payload: MultipartUploadComplete,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(StorageUploadSession).where(
            StorageUploadSession.id == upload_id,
            StorageUploadSession.workspace_id == context.workspace.id,
            StorageUploadSession.status == "pending",
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Multipart upload not found")
    if row.uploaded_size_bytes > row.expected_size_bytes:
        raise HTTPException(status_code=413, detail="Multipart upload exceeds expected size")
    parts = list(
        (
            await session.execute(
                select(StorageUploadPart)
                .where(StorageUploadPart.upload_session_id == row.id)
                .order_by(StorageUploadPart.part_number)
            )
        ).scalars()
    )
    if not parts:
        raise HTTPException(status_code=409, detail="Multipart upload has no uploaded parts")
    provider_parts: list[dict[str, object]] = []
    for part in parts:
        if part.etag is None:
            raise HTTPException(status_code=409, detail="Multipart part is missing an ETag")
        provider_parts.append({"PartNumber": part.part_number, "ETag": part.etag})
    connection = await _connection(session, context.workspace.id, row.connection_id)
    try:
        credential = await resolve_credential(
            session,
            context.workspace.id,
            connection.credential_id,
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        if row.upload_id is None:
            raise StorageConnectionError("Multipart upload ID is unavailable")
        await complete_multipart_upload(
            provider_settings,
            row.object_key,
            row.upload_id,
            provider_parts,
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(
            status_code=503, detail="Multipart upload could not be completed"
        ) from exc
    row.status = "completed"
    row.checksum_sha256 = payload.checksum_sha256
    row.completed_at = datetime.now(UTC)
    obj = StorageObject(
        workspace_id=context.workspace.id,
        connection_id=row.connection_id,
        object_key=row.object_key,
        storage_layer="temporary",
        content_type=row.content_type,
        byte_size=row.uploaded_size_bytes,
        checksum_sha256=payload.checksum_sha256,
        status="committed",
    )
    session.add(obj)
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "status": row.status,
            "object_key": row.object_key,
            "checksum_sha256": row.checksum_sha256,
            "uploaded_size_bytes": row.uploaded_size_bytes,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/uploads/{upload_id}/cancel")
async def cancel_multipart_upload(
    upload_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(StorageUploadSession).where(
            StorageUploadSession.id == upload_id,
            StorageUploadSession.workspace_id == context.workspace.id,
            StorageUploadSession.status.in_(("pending", "initializing")),
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Multipart upload not found")
    connection = await _connection(session, context.workspace.id, row.connection_id)
    try:
        if row.upload_id is not None:
            credential = await resolve_credential(
                session,
                context.workspace.id,
                connection.credential_id,
            )
            provider_settings = resolve_storage_credentials(
                provider=cast(ProviderKey, connection.provider),
                endpoint=connection.endpoint,
                region=connection.region,
                bucket=connection.bucket,
                credential=credential,
            )
            await abort_multipart_upload(
                provider_settings,
                row.object_key,
                row.upload_id,
            )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(
            status_code=503, detail="Multipart upload could not be cancelled"
        ) from exc
    row.status = "aborted"
    aborted_at = datetime.now(UTC)
    row.aborted_at = aborted_at
    await session.commit()
    return {
        "data": {
            "id": str(row.id),
            "status": row.status,
            "aborted_at": aborted_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/objects/{object_id}/download")
async def download_storage_object(
    object_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(StorageObject).where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    _require_workspace_object_key(row.object_key, context.workspace.id)
    connection = await _connection(session, context.workspace.id, row.connection_id)
    if not connection.read_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not readable")
    if connection.provider == "minio" and urlsplit(connection.endpoint or "").hostname == "minio":
        raise HTTPException(
            status_code=409,
            detail="This internal MinIO connection cannot issue browser-reachable signed URLs",
        )
    try:
        credential = await resolve_credential(
            session, context.workspace.id, connection.credential_id
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        url = await generate_download_url(
            provider_settings,
            row.object_key,
            get_settings().storage_download_url_ttl_seconds,
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Secure download unavailable") from exc
    return {
        "data": {
            "object_id": str(row.id),
            "download_url": url,
            "expires_in": get_settings().storage_download_url_ttl_seconds,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.get("/objects/{object_id}/content")
async def read_small_storage_object(
    object_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    """Return a bounded object through the authenticated API for private MinIO networks."""
    max_bytes = 5 * 1024 * 1024
    row = await session.scalar(
        select(StorageObject).where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
            StorageObject.status == "committed",
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    _require_workspace_object_key(row.object_key, context.workspace.id)
    if row.byte_size > max_bytes:
        raise HTTPException(status_code=413, detail="Use a reachable signed URL for larger objects")
    connection = await _connection(session, context.workspace.id, row.connection_id)
    if not connection.read_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not readable")
    try:
        credential = await resolve_credential(
            session, context.workspace.id, connection.credential_id
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        content, _content_type, _etag = await read_storage_object(
            provider_settings,
            row.object_key,
            max_bytes,
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Storage object could not be read") from exc
    if len(content) != row.byte_size or hashlib.sha256(content).hexdigest() != row.checksum_sha256:
        raise HTTPException(status_code=409, detail="Stored object failed integrity verification")
    return {
        "data": {
            "id": str(row.id),
            "filename": row.object_key.rsplit("/", 1)[-1],
            "content_type": row.content_type,
            "content_base64": base64.b64encode(content).decode("ascii"),
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.get("/objects/{object_id}/stream")
async def stream_workspace_storage_object(
    object_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    row = await session.scalar(
        select(StorageObject).where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
            StorageObject.status == "committed",
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    _require_workspace_object_key(row.object_key, context.workspace.id)
    connection = await _connection(session, context.workspace.id, row.connection_id)
    if not connection.read_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not readable")
    try:
        credential = await resolve_credential(
            session, context.workspace.id, connection.credential_id
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        chunks = await open_storage_object_stream(
            provider_settings, row.object_key, row.byte_size, row.checksum_sha256
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Storage object stream unavailable") from exc
    filename = quote(row.object_key.rsplit("/", 1)[-1], safe="")
    return StreamingResponse(
        chunks,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@storage_router.get("/objects/{object_id}")
async def get_storage_object(
    object_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(StorageObject).where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    return {
        "data": {
            "id": str(row.id),
            "connection_id": str(row.connection_id),
            "object_key": row.object_key,
            "storage_layer": row.storage_layer,
            "content_type": row.content_type,
            "byte_size": row.byte_size,
            "checksum_sha256": row.checksum_sha256,
            "status": row.status,
            "dataset_id": str(row.dataset_id) if row.dataset_id else None,
            "dataset_version_id": str(row.dataset_version_id) if row.dataset_version_id else None,
            "created_at": row.created_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


class StorageHoldCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=10, max_length=2000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 10:
            raise ValueError("Hold reason must contain at least 10 characters")
        return cleaned


class StorageHoldRelease(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=10, max_length=2000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 10:
            raise ValueError("Release reason must contain at least 10 characters")
        return cleaned


def _hold_document(row: StorageLegalHold) -> dict[str, object]:
    return {
        "id": str(row.id),
        "object_id": str(row.object_id),
        "status": row.status,
        "reason": row.reason,
        "created_at": row.created_at.isoformat(),
        "release_reason": row.release_reason,
        "released_at": row.released_at.isoformat() if row.released_at else None,
    }


@storage_router.post("/objects/{object_id}/holds", status_code=201)
async def place_storage_legal_hold(
    object_id: UUID,
    payload: StorageHoldCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.holds.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(StorageObject)
        .where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    _require_workspace_object_key(row.object_key, context.workspace.id)
    hold = StorageLegalHold(
        workspace_id=context.workspace.id,
        object_id=row.id,
        reason=payload.reason,
        status="active",
        placed_by=context.membership.user_id if context.membership else None,
    )
    session.add(hold)
    await session.flush()
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="storage.legal_hold.placed",
            resource_type="storage_legal_hold",
            resource_id=hold.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Placed storage object hold",
            metadata_={"object_id": str(row.id)},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(hold)
    return {"data": _hold_document(hold), "meta": {"request_id": context.correlation_id}}


@storage_router.get("/objects/{object_id}/holds")
async def list_storage_legal_holds(
    object_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.holds.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    object_row = await session.scalar(
        select(StorageObject).where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
        )
    )
    if object_row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    holds = list(
        (
            await session.scalars(
                select(StorageLegalHold)
                .where(
                    StorageLegalHold.workspace_id == context.workspace.id,
                    StorageLegalHold.object_id == object_id,
                )
                .order_by(StorageLegalHold.created_at.desc())
            )
        ).all()
    )
    return {
        "data": [_hold_document(hold) for hold in holds],
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/holds/{hold_id}/release")
async def release_storage_legal_hold(
    hold_id: UUID,
    payload: StorageHoldRelease,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.holds.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    hold = await session.scalar(
        select(StorageLegalHold)
        .where(
            StorageLegalHold.id == hold_id,
            StorageLegalHold.workspace_id == context.workspace.id,
        )
        .with_for_update()
    )
    if hold is None:
        raise HTTPException(status_code=404, detail="Storage hold not found")
    if hold.status != "active":
        raise HTTPException(status_code=409, detail="Storage hold is already released")
    hold.status = "released"
    hold.release_reason = payload.reason
    hold.released_at = datetime.now(UTC)
    hold.released_by = context.membership.user_id if context.membership else None
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="storage.legal_hold.released",
            resource_type="storage_legal_hold",
            resource_id=hold.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Released storage object hold",
            metadata_={"object_id": str(hold.object_id)},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(hold)
    return {"data": _hold_document(hold), "meta": {"request_id": context.correlation_id}}


@storage_router.delete("/objects/{object_id}", status_code=204)
async def delete_storage_object_record(
    object_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    row = await session.scalar(
        select(StorageObject)
        .where(
            StorageObject.id == object_id,
            StorageObject.workspace_id == context.workspace.id,
            StorageObject.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storage object not found")
    _require_workspace_object_key(row.object_key, context.workspace.id)
    active_hold = await session.scalar(
        select(StorageLegalHold.id).where(
            StorageLegalHold.workspace_id == context.workspace.id,
            StorageLegalHold.object_id == row.id,
            StorageLegalHold.status == "active",
        )
    )
    if active_hold is not None:
        raise HTTPException(status_code=409, detail="Object deletion is blocked by an active hold")
    if row.dataset_id is not None or row.dataset_version_id is not None:
        raise HTTPException(
            status_code=409,
            detail="Committed dataset objects cannot be deleted directly",
        )
    active_policy = await session.scalar(
        select(StorageRetentionPolicy.id).where(
            StorageRetentionPolicy.workspace_id == context.workspace.id,
            StorageRetentionPolicy.storage_layer == row.storage_layer,
            StorageRetentionPolicy.status == "active",
        )
    )
    if active_policy is not None:
        raise HTTPException(
            status_code=409,
            detail="Object deletion is restricted by an active retention policy",
        )
    connection = await _connection(session, context.workspace.id, row.connection_id)
    if not connection.write_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not writable")
    try:
        credential = await resolve_credential(
            session,
            context.workspace.id,
            connection.credential_id,
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        await delete_storage_object(provider_settings, row.object_key)
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Storage object deletion failed") from exc
    row.deleted_at = datetime.now(UTC)
    row.status = "deleted"
    await session.commit()


class RetentionPolicyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=255)
    storage_layer: str = Field(
        pattern=r"^(bronze|silver|gold|quarantine|documents|exports|artifacts|temporary)$"
    )
    retention_days: int = Field(ge=1, le=36500)


@storage_router.post("/retention-policies", status_code=201)
async def create_retention_policy(
    payload: RetentionPolicyCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = StorageRetentionPolicy(
        workspace_id=context.workspace.id,
        name=payload.name,
        storage_layer=payload.storage_layer,
        retention_days=payload.retention_days,
        status="draft",
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "name": row.name,
            "storage_layer": row.storage_layer,
            "retention_days": row.retention_days,
            "status": row.status,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.get("/retention-policies")
async def list_retention_policies(
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(StorageRetentionPolicy)
                .where(StorageRetentionPolicy.workspace_id == context.workspace.id)
                .order_by(StorageRetentionPolicy.created_at.desc())
            )
        ).scalars()
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "name": row.name,
                "storage_layer": row.storage_layer,
                "retention_days": row.retention_days,
                "status": row.status,
                "activated_at": row.activated_at.isoformat() if row.activated_at else None,
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/retention-policies/{policy_id}/preview")
async def preview_retention_policy(
    policy_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    policy = await session.scalar(
        select(StorageRetentionPolicy).where(
            StorageRetentionPolicy.id == policy_id,
            StorageRetentionPolicy.workspace_id == context.workspace.id,
        )
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Retention policy not found")
    cutoff = datetime.now(UTC) - timedelta(days=policy.retention_days)
    rows = list(
        (
            await session.execute(
                select(StorageObject)
                .where(
                    StorageObject.workspace_id == context.workspace.id,
                    StorageObject.storage_layer == policy.storage_layer,
                    StorageObject.deleted_at.is_(None),
                    StorageObject.created_at < cutoff,
                )
                .order_by(StorageObject.created_at)
            )
        ).scalars()
    )
    policy.previewed_at = datetime.now(UTC)
    await session.commit()
    return {
        "data": {
            "policy_id": str(policy.id),
            "affected_object_count": len(rows),
            "affected_bytes": sum(row.byte_size for row in rows),
            "cutoff": cutoff.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/retention-policies/{policy_id}/activate")
async def activate_retention_policy(
    policy_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    policy = await session.scalar(
        select(StorageRetentionPolicy).where(
            StorageRetentionPolicy.id == policy_id,
            StorageRetentionPolicy.workspace_id == context.workspace.id,
        )
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Retention policy not found")
    policy.status = "active"
    activated_at = datetime.now(UTC)
    policy.activated_at = activated_at
    await session.commit()
    return {
        "data": {
            "id": str(policy.id),
            "status": policy.status,
            "activated_at": activated_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/retention-policies/{policy_id}/execute")
async def execute_retention_policy(
    policy_id: UUID,
    dry_run: bool = True,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    policy = await session.scalar(
        select(StorageRetentionPolicy).where(
            StorageRetentionPolicy.id == policy_id,
            StorageRetentionPolicy.workspace_id == context.workspace.id,
        )
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Retention policy not found")
    if policy.status != "active":
        raise HTTPException(status_code=409, detail="Retention policy is not active")

    cutoff = datetime.now(UTC) - timedelta(days=policy.retention_days)
    rows = list(
        (
            await session.execute(
                select(StorageObject)
                .where(
                    StorageObject.workspace_id == context.workspace.id,
                    StorageObject.storage_layer == policy.storage_layer,
                    StorageObject.deleted_at.is_(None),
                    StorageObject.created_at < cutoff,
                )
                .order_by(StorageObject.created_at)
            )
        ).scalars()
    )
    eligible: list[dict[str, object]] = []
    retained: list[dict[str, object]] = []
    for row in rows:
        hold = await session.scalar(
            select(StorageLegalHold.id).where(
                StorageLegalHold.workspace_id == context.workspace.id,
                StorageLegalHold.object_id == row.id,
                StorageLegalHold.status == "active",
            )
        )
        if hold is not None:
            retained.append({"object_id": str(row.id), "reason": "active_legal_hold"})
            continue
        if row.dataset_id is not None or row.dataset_version_id is not None:
            retained.append({"object_id": str(row.id), "reason": "dataset_reference"})
            continue
        eligible.append({"object_id": str(row.id), "object_key": row.object_key})

    deleted = 0
    if not dry_run:
        for item in eligible:
            row = await session.scalar(
                select(StorageObject).where(
                    StorageObject.id == UUID(str(item["object_id"])),
                    StorageObject.workspace_id == context.workspace.id,
                    StorageObject.deleted_at.is_(None),
                )
            )
            if row is None:
                continue
            connection = await _connection(session, context.workspace.id, row.connection_id)
            if not connection.write_enabled:
                retained.append({"object_id": str(row.id), "reason": "provider_not_writable"})
                continue
            try:
                credential = await resolve_credential(
                    session,
                    context.workspace.id,
                    connection.credential_id,
                )
                provider_settings = resolve_storage_credentials(
                    provider=cast(ProviderKey, connection.provider),
                    endpoint=connection.endpoint,
                    region=connection.region,
                    bucket=connection.bucket,
                    credential=credential,
                )
                await delete_storage_object(provider_settings, row.object_key)
            except (
                HTTPException,
                StorageConfigurationError,
                StorageConnectionError,
                ConnectorError,
            ) as exc:
                retained.append(
                    {
                        "object_id": str(row.id),
                        "reason": "provider_delete_failed",
                        "detail": str(exc),
                    }
                )
                continue
            row.deleted_at = datetime.now(UTC)
            row.status = "deleted"
            deleted += 1
        await session.commit()

    return {
        "data": {
            "policy_id": str(policy.id),
            "dry_run": dry_run,
            "cutoff": cutoff.isoformat(),
            "eligible_count": len(eligible),
            "deleted_count": deleted,
            "retained": retained,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/reconciliation-runs", status_code=201)
async def create_reconciliation_run(
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    dry_run: bool = True,
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = StorageReconciliationRun(
        workspace_id=context.workspace.id,
        status="running",
        dry_run=dry_run,
        details=[],
        started_at=datetime.now(UTC),
    )
    session.add(row)
    await session.flush()
    objects = list(
        (
            await session.execute(
                select(StorageObject).where(
                    StorageObject.workspace_id == context.workspace.id,
                    StorageObject.deleted_at.is_(None),
                )
            )
        ).scalars()
    )
    discrepancies: list[dict[str, object]] = []
    for obj in objects:
        if obj.status != "committed" or len(obj.checksum_sha256) != 64:
            discrepancies.append(
                {
                    "object_id": str(obj.id),
                    "issue": "metadata_integrity",
                }
            )
            continue
        try:
            connection = await _connection(session, context.workspace.id, obj.connection_id)
            credential = await resolve_credential(
                session,
                context.workspace.id,
                connection.credential_id,
            )
            provider_settings = resolve_storage_credentials(
                provider=cast(ProviderKey, connection.provider),
                endpoint=connection.endpoint,
                region=connection.region,
                bucket=connection.bucket,
                credential=credential,
            )
            await verify_storage_object(
                provider_settings,
                obj.object_key,
                obj.byte_size,
                obj.checksum_sha256,
            )
        except (
            HTTPException,
            StorageConfigurationError,
            StorageConnectionError,
            ConnectorError,
        ) as exc:
            discrepancies.append(
                {
                    "object_id": str(obj.id),
                    "issue": "provider_verification_failed",
                    "detail": str(exc),
                }
            )
    row.details = discrepancies
    row.discrepancy_count = len(discrepancies)
    row.status = "completed"
    row.completed_at = datetime.now(UTC)
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "status": row.status,
            "dry_run": row.dry_run,
            "discrepancy_count": row.discrepancy_count,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.get("/reconciliation-runs")
async def list_reconciliation_runs(
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(StorageReconciliationRun)
                .where(StorageReconciliationRun.workspace_id == context.workspace.id)
                .order_by(StorageReconciliationRun.created_at.desc())
            )
        ).scalars()
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "status": row.status,
                "dry_run": row.dry_run,
                "discrepancy_count": row.discrepancy_count,
                "started_at": row.started_at.isoformat() if row.started_at else None,
                "completed_at": row.completed_at.isoformat() if row.completed_at else None,
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


class StorageExportCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=255)
    dataset_id: UUID
    dataset_version_id: UUID | None = None
    connection_id: UUID | None = None
    format: str = Field(pattern=r"^(jsonl|csv|parquet)$")


@storage_router.post("/exports", status_code=201)
async def create_storage_export(
    payload: StorageExportCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await session.scalar(
        select(Dataset).where(
            Dataset.id == payload.dataset_id,
            Dataset.workspace_id == context.workspace.id,
        )
    )
    if dataset is None:
        raise HTTPException(status_code=404, detail="Dataset not found")
    version = None
    if payload.dataset_version_id is not None:
        version = await session.scalar(
            select(DatasetVersion).where(
                DatasetVersion.id == payload.dataset_version_id,
                DatasetVersion.dataset_id == dataset.id,
                DatasetVersion.workspace_id == context.workspace.id,
            )
        )
        if version is None:
            raise HTTPException(status_code=404, detail="Dataset version not found")
    row = StorageExport(
        workspace_id=context.workspace.id,
        dataset_id=dataset.id,
        dataset_version_id=version.id if version else None,
        connection_id=payload.connection_id,
        name=payload.name,
        format=payload.format,
        status="pending",
    )
    session.add(row)
    await session.flush()
    records: list[dict[str, object]] = []
    if version and version.storage_uri:
        from pathlib import Path

        settings_model = get_settings()
        source_path = (Path(settings_model.raw_storage_path) / version.storage_uri).resolve()
        if source_path.is_file():
            try:
                if source_path.suffix == ".parquet":
                    import pyarrow.parquet as pq

                    pq_module = cast(Any, pq)
                    pylist = pq_module.read_table(source_path).to_pylist()
                    records = [
                        cast(dict[str, object], item)
                        for item in cast(list[object], pylist)
                        if isinstance(item, dict)
                    ]
                else:
                    parsed = json.loads(source_path.read_text("utf-8"))
                    if isinstance(parsed, list):
                        parsed_items = cast(list[object], parsed)
                        records = [
                            cast(dict[str, object], item)
                            for item in parsed_items
                            if isinstance(item, dict)
                        ]
            except (json.JSONDecodeError, OSError, TypeError, ValueError):
                records = []
    if payload.format == "jsonl":
        content = "".join(
            json.dumps(record, sort_keys=True, ensure_ascii=False) + "\n" for record in records
        ).encode("utf-8")
    elif payload.format == "csv":
        buffer = io.StringIO(newline="")
        keys = sorted({key for record in records for key in record})
        writer = csv.DictWriter(buffer, fieldnames=keys)
        if keys:
            writer.writeheader()
        writer.writerows(records)
        content = buffer.getvalue().encode("utf-8")
    else:
        try:
            import pyarrow as pa
            import pyarrow.parquet as pq

            pa_module = cast(Any, pa)
            pq_module = cast(Any, pq)
            table = pa_module.Table.from_pylist(records)
            buffer = io.BytesIO()
            pq_module.write_table(table, buffer)
            content = buffer.getvalue()
        except Exception as exc:
            raise HTTPException(
                status_code=503,
                detail="Parquet export could not be generated",
            ) from exc
    checksum = hashlib.sha256(content).hexdigest()
    object_key = managed_object_key(
        context.workspace.id,
        "exports",
        row.id,
        f"{payload.name}.{payload.format}",
        checksum,
    )
    connection_id = payload.connection_id
    if connection_id is None:
        connection_id = await session.scalar(
            select(StorageConnection.id).where(
                StorageConnection.workspace_id == context.workspace.id,
                StorageConnection.is_default.is_(True),
                StorageConnection.status == "configured",
            )
        )
    if connection_id is None:
        raise HTTPException(
            status_code=422,
            detail="A storage connection or default connection is required",
        )
    connection = await _connection(session, context.workspace.id, connection_id)
    if not connection.write_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not writable")
    try:
        credential = await resolve_credential(
            session,
            context.workspace.id,
            connection.credential_id,
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        await put_storage_object(
            provider_settings,
            object_key,
            content,
            {
                "jsonl": "application/x-ndjson",
                "csv": "text/csv",
                "parquet": "application/vnd.apache.parquet",
            }[payload.format],
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        row.status = "failed"
        await session.commit()
        raise HTTPException(status_code=503, detail="Storage export could not be written") from exc
    row.status = "completed"
    row.object_key = object_key
    row.checksum_sha256 = checksum
    row.byte_size = len(content)
    row.completed_at = datetime.now(UTC)
    session.add(
        StorageObject(
            workspace_id=context.workspace.id,
            connection_id=connection.id,
            object_key=object_key,
            storage_layer="exports",
            content_type={
                "jsonl": "application/x-ndjson",
                "csv": "text/csv",
                "parquet": "application/vnd.apache.parquet",
            }[payload.format],
            byte_size=len(content),
            checksum_sha256=checksum,
            status="committed",
            dataset_id=dataset.id,
            dataset_version_id=version.id if version else None,
        )
    )
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="storage.export.completed",
            resource_type="storage_export",
            resource_id=row.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary=f"Export {row.name} created",
            metadata_={"format": row.format, "byte_size": row.byte_size},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "name": row.name,
            "format": row.format,
            "status": row.status,
            "object_key": row.object_key,
            "checksum_sha256": row.checksum_sha256,
            "byte_size": row.byte_size,
        },
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.get("/exports")
async def list_storage_exports(
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(StorageExport)
                .where(StorageExport.workspace_id == context.workspace.id)
                .order_by(StorageExport.created_at.desc())
            )
        ).scalars()
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "name": row.name,
                "dataset_id": str(row.dataset_id),
                "dataset_version_id": (
                    str(row.dataset_version_id) if row.dataset_version_id else None
                ),
                "format": row.format,
                "status": row.status,
                "object_key": row.object_key,
                "checksum_sha256": row.checksum_sha256,
                "byte_size": row.byte_size,
                "completed_at": row.completed_at.isoformat() if row.completed_at else None,
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@storage_router.post("/datasets/{dataset_id}/versions/{version_id}/publish-gold")
async def publish_gold_dataset_version(
    dataset_id: UUID,
    version_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("storage.connections.manage")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await session.scalar(
        select(Dataset).where(
            Dataset.id == dataset_id,
            Dataset.workspace_id == context.workspace.id,
        )
    )
    if dataset is None:
        raise HTTPException(status_code=404, detail="Dataset not found")
    source = await session.scalar(
        select(DatasetVersion).where(
            DatasetVersion.id == version_id,
            DatasetVersion.dataset_id == dataset.id,
            DatasetVersion.workspace_id == context.workspace.id,
        )
    )
    if source is None:
        raise HTTPException(status_code=404, detail="Dataset version not found")
    connection = await session.scalar(
        select(StorageConnection).where(
            StorageConnection.workspace_id == context.workspace.id,
            StorageConnection.is_default.is_(True),
            StorageConnection.status == "configured",
        )
    )
    if connection is None:
        raise HTTPException(
            status_code=422,
            detail="A default writable storage connection is required",
        )
    if not connection.write_enabled:
        raise HTTPException(status_code=409, detail="Storage connection is not writable")
    from pathlib import Path

    source_path = (
        Path(get_settings().raw_storage_path) / source.storage_uri if source.storage_uri else None
    )
    if source_path is None or not source_path.resolve().is_file():
        raise HTTPException(status_code=409, detail="Source dataset object is unavailable")
    content = source_path.read_bytes()
    checksum = hashlib.sha256(content).hexdigest()
    key = managed_object_key(
        context.workspace.id,
        "gold",
        source.id,
        f"{dataset.name}.parquet",
        checksum,
    )
    try:
        credential = await resolve_credential(
            session,
            context.workspace.id,
            connection.credential_id,
        )
        provider_settings = resolve_storage_credentials(
            provider=cast(ProviderKey, connection.provider),
            endpoint=connection.endpoint,
            region=connection.region,
            bucket=connection.bucket,
            credential=credential,
        )
        await put_storage_object(
            provider_settings,
            key,
            content,
            "application/vnd.apache.parquet",
        )
    except (ConnectorError, StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Gold publication failed") from exc
    next_version = (
        int(
            await session.scalar(
                select(func.max(DatasetVersion.version_number)).where(
                    DatasetVersion.dataset_id == dataset.id,
                    DatasetVersion.workspace_id == context.workspace.id,
                )
            )
            or source.version_number
        )
        + 1
    )
    manifest_content = json.dumps(
        {
            "schema_version": 1,
            "workspace_id": str(context.workspace.id),
            "dataset_id": str(dataset.id),
            "version_number": next_version,
            "storage_layer": "gold",
            "parent_version_id": str(source.id),
            "record_count": source.record_count,
            "objects": [
                {
                    "role": "gold",
                    "key": key,
                    "size_bytes": len(content),
                    "checksum_sha256": checksum,
                }
            ],
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    manifest_key = managed_object_key(
        context.workspace.id,
        "manifests",
        dataset.id,
        f"{next_version}.json",
        hashlib.sha256(manifest_content).hexdigest(),
    )
    try:
        await put_storage_object(
            provider_settings, manifest_key, manifest_content, "application/json"
        )
        stored_manifest, _, _ = await read_storage_object(
            provider_settings, manifest_key, max_bytes=len(manifest_content)
        )
        if stored_manifest != manifest_content:
            raise StorageConnectionError("Stored manifest failed integrity verification")
    except (StorageConfigurationError, StorageConnectionError) as exc:
        raise HTTPException(status_code=503, detail="Gold manifest verification failed") from exc
    gold = DatasetVersion(
        workspace_id=context.workspace.id,
        dataset_id=dataset.id,
        version_number=next_version,
        storage_connection_id=connection.id,
        storage_layer="gold",
        publication_status="COMMITTED",
        storage_uri=key,
        manifest_reference=manifest_key,
        schema_definition=source.schema_definition,
        checksum=checksum,
        record_count=source.record_count,
        size_bytes=len(content),
        object_count=1,
        physical_size_bytes=len(content),
        parent_version_id=source.id,
        integrity_status="verified",
    )
    session.add(gold)
    await session.flush()
    session.add(
        StorageObject(
            workspace_id=context.workspace.id,
            connection_id=connection.id,
            object_key=key,
            storage_layer="gold",
            content_type="application/vnd.apache.parquet",
            byte_size=len(content),
            checksum_sha256=checksum,
            status="committed",
            dataset_id=dataset.id,
            dataset_version_id=gold.id,
        )
    )
    dataset.storage_uri = key
    dataset.status = "ready"
    dataset.record_count = source.record_count
    dataset.size_bytes = len(content)
    await session.commit()
    await session.refresh(gold)
    return {
        "data": {
            "id": str(gold.id),
            "dataset_id": str(dataset.id),
            "version_number": gold.version_number,
            "storage_layer": gold.storage_layer,
            "publication_status": gold.publication_status,
            "checksum": gold.checksum,
        },
        "meta": {"request_id": context.correlation_id},
    }
