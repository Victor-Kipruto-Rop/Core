from datetime import UTC, datetime
from secrets import token_urlsafe
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.auth import PERMISSIONS, generate_api_key
from ....core.credential_crypto import CredentialCryptoError, encrypt_credential_value
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.auth import (
    ApiKey,
    ApiKeyPermission,
    CredentialVersion,
    Permission,
    Role,
    RolePermission,
    ServiceAccount,
    ServiceAccountPermission,
)
from ....models.connector import Credential

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["security"])


@router.get("/roles")
async def list_roles(
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    result = await session.execute(
        select(Role)
        .where(Role.workspace_id.is_(None), Role.is_system_role.is_(True))
        .order_by(Role.key)
    )
    rows = list(result.scalars())
    grants: dict[UUID, list[str]] = {role.id: [] for role in rows}
    if grants:
        result = await session.execute(
            select(RolePermission.role_id, Permission.key)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(RolePermission.role_id.in_(grants))
            .order_by(Permission.key)
        )
        for role_id, permission_key in result.all():
            grants[role_id].append(permission_key)
    return {
        "data": [
            {
                "id": str(row.id),
                "key": row.key,
                "name": row.name,
                "description": row.description,
                "is_system_role": row.is_system_role,
                "permission_keys": grants[row.id],
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/permissions")
async def list_permissions(
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    result = await session.execute(select(Permission).order_by(Permission.key))
    rows = list(result.scalars())
    return {
        "data": [
            {
                "id": str(row.id),
                "key": row.key,
                "name": row.name,
                "resource_type": row.resource_type,
                "action": row.action,
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


def _api_key_audit(context: WorkspaceContext, row: ApiKey, action: str) -> AuditLog:
    return AuditLog(
        workspace_id=context.workspace.id,
        actor_id=context.membership.user_id if context.membership else None,
        actor_type=context.principal.principal_type,
        action=action,
        resource_type="api_key",
        resource_id=row.id,
        outcome="success",
        request_id=context.correlation_id,
        change_summary="API key created" if action == "api_key.created" else "API key revoked",
        metadata_={},
        created_at=datetime.now(UTC),
    )


class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    permission_keys: list[str] = Field(min_length=1, max_length=len(PERMISSIONS))
    service_account_id: UUID | None = None
    expires_at: datetime | None = None

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("permission_keys")
    @classmethod
    def permission_keys_must_be_unique(cls, values: list[str]) -> list[str]:
        if len(set(values)) != len(values):
            raise ValueError("Permission keys must be unique")
        return values

    @field_validator("expires_at")
    @classmethod
    def expiry_must_be_future_and_timezone_aware(cls, value: datetime | None) -> datetime | None:
        if value is not None and (value.tzinfo is None or value <= datetime.now(UTC)):
            raise ValueError("Expiration must be a future timezone-aware timestamp")
        return value


@router.get("/api-keys")
async def list_api_keys(
    context: WorkspaceContext = Depends(require_workspace_permission("api_keys.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(ApiKey)
                .where(
                    ApiKey.workspace_id == context.workspace.id,
                    ApiKey.status != "revoked",
                )
                .order_by(ApiKey.created_at.desc(), ApiKey.id)
            )
        ).scalars()
    )
    permissions_by_key: dict[UUID, list[str]] = {row.id: [] for row in rows}
    if rows:
        grants = await session.execute(
            select(ApiKeyPermission.api_key_id, Permission.key)
            .join(Permission, Permission.id == ApiKeyPermission.permission_id)
            .where(ApiKeyPermission.api_key_id.in_(permissions_by_key))
            .order_by(Permission.key)
        )
        for key_id, permission_key in grants.all():
            permissions_by_key[key_id].append(permission_key)
    now = datetime.now(UTC)
    return {
        "data": [
            {
                "id": str(row.id),
                "name": row.name,
                "key_prefix": row.key_prefix,
                "status": (
                    "expired"
                    if row.status == "active" and row.expires_at and row.expires_at <= now
                    else row.status
                ),
                "permission_keys": permissions_by_key[row.id],
                "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                "last_used_at": row.last_used_at.isoformat() if row.last_used_at else None,
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/api-keys", status_code=201)
async def create_api_key(
    payload: ApiKeyCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("api_keys.create")),
    session: AsyncSession = Depends(get_db_session),
    *,
    response: Response,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    requested_permissions = set(payload.permission_keys)
    known_permissions = {key for key, *_ in PERMISSIONS}
    if unknown_permissions := requested_permissions - known_permissions:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown permission keys: {', '.join(sorted(unknown_permissions))}",
        )
    if not requested_permissions.issubset(context.permissions):
        raise HTTPException(status_code=403, detail="Cannot grant permissions you do not have")
    service_account = None
    if payload.service_account_id is not None:
        service_account = await session.scalar(
            select(ServiceAccount).where(
                ServiceAccount.id == payload.service_account_id,
                ServiceAccount.workspace_id == context.workspace.id,
                ServiceAccount.status == "active",
                ServiceAccount.disabled_at.is_(None),
            )
        )
        if service_account is None:
            raise HTTPException(status_code=404, detail="Service account not found")
        service_permissions = frozenset(
            (
                await session.execute(
                    select(Permission.key)
                    .join(
                        ServiceAccountPermission,
                        ServiceAccountPermission.permission_id == Permission.id,
                    )
                    .where(ServiceAccountPermission.service_account_id == service_account.id)
                )
            ).scalars()
        )
        if not requested_permissions.issubset(service_permissions):
            raise HTTPException(
                status_code=403,
                detail="API key permissions exceed the service account permissions",
            )
    permission_rows = list(
        (
            await session.execute(
                select(Permission).where(Permission.key.in_(requested_permissions))
            )
        ).scalars()
    )
    permission_rows_by_key = {row.key: row for row in permission_rows}
    if missing_permissions := requested_permissions - permission_rows_by_key.keys():
        raise HTTPException(
            status_code=503,
            detail=f"Permission catalog is missing: {', '.join(sorted(missing_permissions))}",
        )

    raw_key, digest, prefix = generate_api_key("live")
    row = ApiKey(
        workspace_id=context.workspace.id,
        name=payload.name,
        key_prefix=prefix,
        key_hash=digest,
        created_by=context.membership.user_id if context.membership else None,
        service_account_id=service_account.id if service_account else None,
        status="active",
        expires_at=payload.expires_at,
        created_at=datetime.now(UTC),
    )
    session.add(row)
    await session.flush()
    for permission_key in sorted(requested_permissions):
        session.add(
            ApiKeyPermission(
                api_key_id=row.id,
                permission_id=permission_rows_by_key[permission_key].id,
                created_at=datetime.now(UTC),
            )
        )
    session.add(_api_key_audit(context, row, "api_key.created"))
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "name": row.name,
            "key_prefix": row.key_prefix,
            "service_account_id": (str(row.service_account_id) if row.service_account_id else None),
            "key": raw_key,
            "message": "Store this key now. It will not be shown again.",
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.delete("/api-keys/{key_id}", status_code=204)
async def revoke_api_key(
    key_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("api_keys.revoke")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    row = await session.scalar(
        select(ApiKey)
        .where(
            ApiKey.id == key_id,
            ApiKey.workspace_id == context.workspace.id,
        )
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="API key not found")
    if row.status == "revoked":
        return
    row.status = "revoked"
    row.revoked_at = datetime.now(UTC)
    session.add(_api_key_audit(context, row, "api_key.revoked"))
    await session.commit()


def _service_account_audit(context: WorkspaceContext, row: ServiceAccount, action: str) -> AuditLog:
    return AuditLog(
        workspace_id=context.workspace.id,
        actor_id=context.membership.user_id if context.membership else None,
        actor_type=context.principal.principal_type,
        action=action,
        resource_type="service_account",
        resource_id=row.id,
        outcome="success",
        request_id=context.correlation_id,
        change_summary=(
            "Service account created"
            if action == "service_account.created"
            else "Service account disabled"
        ),
        metadata_={},
        created_at=datetime.now(UTC),
    )


class ServiceAccountCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    permission_keys: list[str] = Field(min_length=1, max_length=len(PERMISSIONS))

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("permission_keys")
    @classmethod
    def permission_keys_must_be_unique(cls, values: list[str]) -> list[str]:
        if len(set(values)) != len(values):
            raise ValueError("Permission keys must be unique")
        return values


@router.get("/service-accounts")
async def list_service_accounts(
    context: WorkspaceContext = Depends(require_workspace_permission("service_accounts.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(ServiceAccount)
                .where(ServiceAccount.workspace_id == context.workspace.id)
                .order_by(ServiceAccount.name)
            )
        ).scalars()
    )
    permissions_by_account: dict[UUID, list[str]] = {row.id: [] for row in rows}
    if rows:
        grants = await session.execute(
            select(ServiceAccountPermission.service_account_id, Permission.key)
            .join(Permission, Permission.id == ServiceAccountPermission.permission_id)
            .where(ServiceAccountPermission.service_account_id.in_(permissions_by_account))
            .order_by(Permission.key)
        )
        for account_id, permission_key in grants.all():
            permissions_by_account[account_id].append(permission_key)
    return {
        "data": [
            {
                "id": str(row.id),
                "name": row.name,
                "description": row.description,
                "external_client_id": row.external_client_id,
                "status": row.status,
                "permission_keys": permissions_by_account[row.id],
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/service-accounts", status_code=201)
async def create_service_account(
    payload: ServiceAccountCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("service_accounts.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    requested_permissions = set(payload.permission_keys)
    known_permissions = {key for key, *_ in PERMISSIONS}
    if unknown_permissions := requested_permissions - known_permissions:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown permission keys: {', '.join(sorted(unknown_permissions))}",
        )
    if not requested_permissions.issubset(context.permissions):
        raise HTTPException(status_code=403, detail="Cannot grant permissions you do not have")
    permission_rows = list(
        (
            await session.execute(
                select(Permission).where(Permission.key.in_(requested_permissions))
            )
        ).scalars()
    )
    permission_rows_by_key = {row.key: row for row in permission_rows}
    if missing_permissions := requested_permissions - permission_rows_by_key.keys():
        raise HTTPException(
            status_code=503,
            detail=f"Permission catalog is missing: {', '.join(sorted(missing_permissions))}",
        )
    row = ServiceAccount(
        workspace_id=context.workspace.id,
        name=payload.name,
        description=payload.description,
        external_client_id=f"service-{token_urlsafe(16)}",
        created_by=context.membership.user_id if context.membership else None,
        status="active",
    )
    session.add(row)
    await session.flush()
    for permission_key in sorted(requested_permissions):
        session.add(
            ServiceAccountPermission(
                service_account_id=row.id,
                permission_id=permission_rows_by_key[permission_key].id,
                created_at=datetime.now(UTC),
            )
        )
    session.add(_service_account_audit(context, row, "service_account.created"))
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "name": row.name,
            "external_client_id": row.external_client_id,
            "status": row.status,
            "permission_keys": sorted(requested_permissions),
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.delete("/service-accounts/{service_account_id}", status_code=204)
async def disable_service_account(
    service_account_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("service_accounts.delete")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    row = await session.scalar(
        select(ServiceAccount)
        .where(
            ServiceAccount.id == service_account_id,
            ServiceAccount.workspace_id == context.workspace.id,
        )
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Service account not found")
    if row.status == "disabled":
        return
    row.status = "disabled"
    row.disabled_at = datetime.now(UTC)
    session.add(_service_account_audit(context, row, "service_account.disabled"))
    await session.commit()


class CredentialCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    credential_type: str = Field(min_length=2, max_length=64)
    plaintext_value: str = Field(min_length=1, max_length=10000)


@router.get("/credentials")
async def list_credential_metadata(
    context: WorkspaceContext = Depends(require_workspace_permission("credentials.read_metadata")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(Credential)
                .where(
                    Credential.workspace_id == context.workspace.id,
                    Credential.status == "active",
                )
                .order_by(Credential.name)
            )
        ).scalars()
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "name": row.name,
                "credential_type": row.credential_type,
                "status": row.status,
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/credentials", status_code=201)
async def create_credential(
    payload: CredentialCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("credentials.create")),
    session: AsyncSession = Depends(get_db_session),
    *,
    response: Response,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    row = Credential(
        workspace_id=context.workspace.id,
        name=payload.name,
        credential_type=payload.credential_type,
        secret_reference=f"encrypted://credential/{token_urlsafe(16)}",
        status="active",
    )
    session.add(row)
    await session.flush()
    try:
        encrypted, key_version = await encrypt_credential_value(
            payload.plaintext_value,
            context.workspace.id,
            row.id,
        )
    except CredentialCryptoError as exc:
        await session.rollback()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    row.encryption_key_version = key_version
    session.add(
        CredentialVersion(
            workspace_id=context.workspace.id,
            credential_id=row.id,
            version_number=1,
            encrypted_payload=encrypted,
            encryption_key_version=key_version,
            created_at=datetime.now(UTC),
        )
    )
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="credential.created",
            resource_type="credential",
            resource_id=row.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Credential stored",
            metadata_={},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(row)
    return {
        "data": {
            "id": str(row.id),
            "name": row.name,
            "credential_type": row.credential_type,
            "status": row.status,
        },
        "meta": {"request_id": context.correlation_id},
    }
