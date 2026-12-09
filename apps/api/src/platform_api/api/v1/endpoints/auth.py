from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.auth import Principal, get_principal
from ....database.session import get_db_session
from ....models.auth import Permission, Role, RolePermission
from ....models.core import User, Workspace, WorkspaceMembership

router = APIRouter(prefix="/auth", tags=["authentication"])


async def _synchronize_user(principal: Principal, session: AsyncSession) -> User:
    user = await session.scalar(
        select(User).where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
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
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    return {"data": {"logged_out": True}, "meta": {}}
