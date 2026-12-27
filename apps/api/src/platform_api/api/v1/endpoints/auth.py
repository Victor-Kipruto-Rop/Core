from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from platform_shared import get_settings
from pydantic import BaseModel
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.auth import Principal, get_principal
from ....core.token_revocation import TokenRevocationUnavailable, revoke_subject_tokens
from ....database.session import get_db_session
from ....identity.deletion import IdentityDeletionError, revoke_upstream_sessions
from ....models.audit import AuditLog
from ....models.auth import Permission, Role, RolePermission
from ....models.core import User, Workspace, WorkspaceMembership
from ....models.identity_deletion import IdentityDeletionJob

router = APIRouter(prefix="/auth", tags=["authentication"])


class DeleteAccountRequest(BaseModel):
    confirmation: Literal["DELETE"]


async def _synchronize_user(principal: Principal, session: AsyncSession) -> User:
    user = await session.scalar(
        select(User)
        .where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None:
        user = User(
            external_identity_id=principal.subject,
            identity_issuer=principal.issuer,
            email=(principal.email or f"{principal.subject}@local.invalid").strip().lower(),
            email_verified=principal.email_verified,
            display_name=principal.name or "Platform User",
            status="active",
            last_login_at=datetime.now(UTC),
        )
        session.add(user)
    else:
        if user.disabled_at is not None or user.status != "active":
            raise HTTPException(status_code=403, detail="Account is disabled")
        user.last_login_at = datetime.now(UTC)
        user.email_verified = principal.email_verified
        if principal.email:
            email = principal.email.strip().lower()
            if email != user.email:
                existing_user = await session.scalar(
                    select(User.id).where(
                        func.lower(User.email) == email,
                        User.id != user.id,
                    )
                )
                if existing_user is not None:
                    raise HTTPException(
                        status_code=409,
                        detail="Email address is already associated with another account",
                    )
                user.email = email
    await session.commit()
    await session.refresh(user)
    return user


def _user_payload(user: User) -> dict[str, object]:
    return {
        "id": str(user.id),
        "external_identity_id": user.external_identity_id,
        "email": user.email,
        "email_verified": user.email_verified,
        "display_name": user.display_name,
        "status": user.status,
    }


@router.get("/me")
async def auth_me(
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    user = await _synchronize_user(principal, session)
    return {
        "data": _user_payload(user),
        "meta": {},
    }


@router.post("/provision")
async def provision_identity(
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if principal.principal_type != "user" or principal.issuer is None:
        raise HTTPException(status_code=403, detail="A user identity is required")

    user = await _synchronize_user(principal, session)
    membership_rows = await session.execute(
        select(Workspace, WorkspaceMembership, Role)
        .join(WorkspaceMembership, WorkspaceMembership.workspace_id == Workspace.id)
        .outerjoin(
            Role,
            or_(
                and_(
                    WorkspaceMembership.role_id.is_not(None),
                    Role.id == WorkspaceMembership.role_id,
                    or_(
                        Role.workspace_id.is_(None),
                        Role.workspace_id == Workspace.id,
                    ),
                ),
                and_(
                    WorkspaceMembership.role_id.is_(None),
                    Role.workspace_id.is_(None),
                    Role.key == WorkspaceMembership.role,
                ),
            ),
        )
        .where(
            WorkspaceMembership.user_id == user.id,
            WorkspaceMembership.status == "active",
            WorkspaceMembership.suspended_at.is_(None),
            Workspace.status == "active",
            Workspace.deleted_at.is_(None),
        )
        .order_by(Workspace.created_at.desc())
    )
    rows = membership_rows.all()
    role_ids = {role.id for _, _, role in rows if role is not None}
    permissions_by_role: dict[object, set[str]] = {}
    if role_ids:
        permission_rows = await session.execute(
            select(RolePermission.role_id, Permission.key)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(RolePermission.role_id.in_(role_ids))
        )
        for role_id, permission_key in permission_rows.all():
            permissions_by_role.setdefault(role_id, set()).add(permission_key)

    workspaces: list[dict[str, object]] = []
    for workspace, membership, role in rows:
        if role is None:
            continue
        permissions = permissions_by_role.get(role.id, set())
        if "workspace.read" not in permissions:
            continue
        workspaces.append(
            {
                "workspace_id": str(workspace.id),
                "name": workspace.name,
                "slug": workspace.slug,
                "role": role.key,
                "permissions": sorted(permissions),
                "onboarding_completed": membership.onboarding_completed_at is not None,
            }
        )

    return {
        "data": {
            "user": _user_payload(user),
            "workspaces": workspaces,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/session")
async def auth_session(
    principal: Principal = Depends(get_principal),
) -> dict[str, object]:
    return {
        "data": {
            "authenticated": True,
            "principal_id": principal.principal_id,
            "principal_type": principal.principal_type,
            "email_verified": principal.email_verified,
            "email": principal.email,
        },
        "meta": {},
    }


@router.post("/logout")
async def auth_logout(
    principal: Principal = Depends(get_principal),
) -> dict[str, object]:
    if principal.principal_type != "user" or principal.issuer is None:
        raise HTTPException(status_code=403, detail="A user identity is required")
    try:
        await revoke_subject_tokens(principal.issuer, principal.subject)
        await revoke_upstream_sessions(principal.subject, principal.issuer)
    except TokenRevocationUnavailable as error:
        raise HTTPException(
            status_code=503,
            detail={"code": "SESSION_REVOCATION_UNAVAILABLE", "message": "Could not end sessions."},
        ) from error
    except IdentityDeletionError as error:
        raise HTTPException(
            status_code=503,
            detail={"code": "SESSION_REVOCATION_UNAVAILABLE", "message": "Could not end sessions."},
        ) from error
    return {"data": {"logged_out": True, "scope": "all_provider_sessions"}, "meta": {}}


@router.delete("/account", status_code=202)
async def delete_account(
    payload: DeleteAccountRequest,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if principal.principal_type != "user" or principal.issuer is None:
        raise HTTPException(status_code=403, detail="A user identity is required")

    user = await session.scalar(
        select(User)
        .where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None:
        raise HTTPException(status_code=404, detail="Account not found")

    if user.status != "active" or user.disabled_at is not None:
        raise HTTPException(status_code=409, detail="Account is not active")

    owner_query = (
        select(WorkspaceMembership.id)
        .outerjoin(Role, Role.id == WorkspaceMembership.role_id)
        .where(
            WorkspaceMembership.user_id == user.id,
            WorkspaceMembership.status != "removed",
            or_(
                WorkspaceMembership.role == "owner",
                Role.key == "owner",
            ),
        )
        .limit(1)
    )
    if await session.scalar(owner_query) is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "ACCOUNT_OWNS_WORKSPACE",
                "message": "Transfer workspace ownership before deleting this account.",
            },
        )

    settings = get_settings()
    if (
        not settings.identity_deletion_enabled
        or not settings.oidc_issuer
        or not settings.oidc_server_issuer
        or not settings.keycloak_deletion_client_id
        or not settings.keycloak_deletion_client_secret
        or not settings.keycloak_deletion_client_secret.get_secret_value()
    ):
        raise HTTPException(
            status_code=503,
            detail={
                "code": "IDENTITY_DELETION_UNAVAILABLE",
                "message": "Identity deletion is temporarily unavailable.",
            },
        )

    now = datetime.now(UTC)
    memberships = (
        await session.scalars(
            select(WorkspaceMembership)
            .where(
                WorkspaceMembership.user_id == user.id,
                WorkspaceMembership.status != "removed",
            )
            .order_by(WorkspaceMembership.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).all()
    # A concurrent ownership transfer may have completed before the membership
    # locks were acquired. Re-check using the current locked membership rows.
    if await session.scalar(owner_query) is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "ACCOUNT_OWNS_WORKSPACE",
                "message": "Transfer workspace ownership before deleting this account.",
            },
        )
    for membership in memberships:
        session.add(
            AuditLog(
                workspace_id=membership.workspace_id,
                actor_id=user.id,
                actor_type="user",
                action="account.deletion_requested",
                resource_type="user_account",
                resource_id=user.id,
                outcome="success",
                request_id=getattr(request.state, "correlation_id", None),
                change_summary="Account profile anonymized and workspace access removed.",
                metadata_={},
                created_at=now,
            )
        )
        membership.status = "removed"
        membership.suspended_at = now
        membership.authorization_version += 1

    user.status = "deleted"
    user.disabled_at = now
    user.email = f"deleted+{user.id}@users.invalid"
    user.email_verified = False
    user.display_name = "Deleted account"
    user.last_login_at = None
    user.profile_metadata = {}

    session.add(
        IdentityDeletionJob(
            user_id=user.id,
            external_subject=principal.subject,
            identity_issuer=principal.issuer,
            status="pending",
            attempt_count=0,
            created_at=now,
            available_at=now,
        )
    )

    await session.commit()
    return {
        "data": {"deletion_status": "pending"},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
