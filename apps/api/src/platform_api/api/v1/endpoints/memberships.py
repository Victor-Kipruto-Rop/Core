from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, model_validator
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ....core.auth import Principal, get_principal
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....core.workspace_limits import configured_member_limit
from ....database.session import get_db_session
from ....email import send_workspace_invitation
from ....models.audit import AuditLog, OutboxEvent
from ....models.auth import Role, WorkspaceInvitation
from ....models.core import User, Workspace, WorkspaceMembership

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["memberships"])

accept_router = APIRouter(prefix="/invitations", tags=["invitations"])


class InvitationAccept(BaseModel):
    token: str = Field(min_length=32, max_length=128)


class InvitationPreview(BaseModel):
    token: str = Field(min_length=32, max_length=128)


async def _verified_invitation_user(
    principal: Principal,
    session: AsyncSession,
) -> User:
    if principal.principal_type != "user" or not principal.email_verified:
        raise HTTPException(status_code=403, detail="A verified user identity is required")
    user = await session.scalar(
        select(User)
        .where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        user is None
        or not user.email_verified
        or user.status != "active"
        or user.disabled_at is not None
    ):
        raise HTTPException(status_code=403, detail="A verified active user is required")
    return user


async def _ensure_active_member_capacity(
    workspace: Workspace,
    session: AsyncSession,
) -> None:
    try:
        member_limit = configured_member_limit(workspace)
    except ValueError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "WORKSPACE_LIMITS_INVALID",
                "message": "Workspace member limits are invalid.",
            },
        ) from exc
    if member_limit is None:
        return
    active_count = int(
        await session.scalar(
            select(func.count(WorkspaceMembership.id)).where(
                WorkspaceMembership.workspace_id == workspace.id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
            )
        )
        or 0
    )
    if active_count >= member_limit:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "WORKSPACE_MEMBER_LIMIT_REACHED",
                "message": "This workspace has reached its active member limit.",
            },
        )


@accept_router.get("/pending")
async def list_pending_invitations(
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    user = await _verified_invitation_user(principal, session)
    inviter = aliased(User)
    rows = (
        await session.execute(
            select(WorkspaceInvitation, Workspace, Role, inviter)
            .join(Workspace, Workspace.id == WorkspaceInvitation.workspace_id)
            .join(Role, Role.id == WorkspaceInvitation.role_id)
            .join(inviter, inviter.id == WorkspaceInvitation.invited_by)
            .where(
                WorkspaceInvitation.email == user.email.lower(),
                WorkspaceInvitation.status == "pending",
                WorkspaceInvitation.expires_at > datetime.now(UTC),
                Workspace.status == "active",
                Workspace.deleted_at.is_(None),
            )
            .order_by(WorkspaceInvitation.expires_at, WorkspaceInvitation.id)
        )
    ).all()
    return {
        "data": [
            {
                "id": str(invitation.id),
                "workspace_id": str(invitation.workspace_id),
                "workspace_name": workspace.name,
                "role_name": role.name,
                "invited_by": invited_by.display_name,
                "expires_at": invitation.expires_at.isoformat(),
            }
            for invitation, workspace, role, invited_by in rows
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@accept_router.post("/preview")
async def preview_invitation(
    payload: InvitationPreview,
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    token_hash = sha256(payload.token.encode("utf-8")).hexdigest()
    invitation = await session.scalar(
        select(WorkspaceInvitation).where(WorkspaceInvitation.token_hash == token_hash)
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")

    workspace = await session.get(Workspace, invitation.workspace_id)
    role = await session.get(Role, invitation.role_id)
    inviter = await session.get(User, invitation.invited_by)
    if workspace is None or role is None or inviter is None:
        raise HTTPException(status_code=404, detail="Invitation not found")

    if invitation.status == "accepted":
        status = "accepted"
    elif invitation.status == "expired":
        status = "expired"
    elif invitation.status != "pending":
        status = "revoked"
    elif invitation.expires_at <= datetime.now(UTC):
        status = "expired"
    else:
        status = "pending"

    return {
        "data": {
            "status": status,
            "email": invitation.email,
            "workspace_name": workspace.name,
            "role_name": role.name,
            "invited_by": inviter.display_name,
            "expires_at": invitation.expires_at.isoformat(),
        },
        "meta": {},
    }


@accept_router.post("/accept")
async def accept_invitation(
    payload: InvitationAccept,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    token_hash = sha256(payload.token.encode("utf-8")).hexdigest()
    invitation = await session.scalar(
        select(WorkspaceInvitation)
        .where(WorkspaceInvitation.token_hash == token_hash)
        .with_for_update()
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    user = await _verified_invitation_user(principal, session)
    if user.email.casefold() != invitation.email.casefold():
        raise HTTPException(
            status_code=403,
            detail="Authenticated identity does not match the invitation",
        )
    if invitation.status == "accepted":
        existing = await session.scalar(
            select(WorkspaceMembership).where(
                WorkspaceMembership.workspace_id == invitation.workspace_id,
                WorkspaceMembership.user_id == user.id,
            )
        )
        if existing is not None and existing.status == "active" and existing.suspended_at is None:
            return {
                "data": {
                    "workspace_id": str(invitation.workspace_id),
                    "status": "accepted",
                    "already_accepted": True,
                },
                "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
            }
        raise HTTPException(status_code=409, detail="Invitation is no longer available")
    if invitation.status != "pending":
        raise HTTPException(status_code=404, detail="Invitation not found")
    if invitation.expires_at <= datetime.now(UTC):
        raise HTTPException(status_code=404, detail="Invitation not found")

    workspace = await session.scalar(
        select(Workspace).where(Workspace.id == invitation.workspace_id).with_for_update()
    )
    role = await session.get(Role, invitation.role_id)
    if (
        workspace is None
        or workspace.deleted_at is not None
        or workspace.status != "active"
        or role is None
        or role.workspace_id not in (None, workspace.id)
    ):
        raise HTTPException(status_code=404, detail="Invitation not found")

    existing = await session.scalar(
        select(WorkspaceMembership)
        .where(
            WorkspaceMembership.workspace_id == invitation.workspace_id,
            WorkspaceMembership.user_id == user.id,
        )
        .with_for_update()
    )
    now = datetime.now(UTC)
    already_member = (
        existing is not None and existing.status == "active" and existing.suspended_at is None
    )
    if not already_member:
        await _ensure_active_member_capacity(workspace, session)
    if existing is None:
        session.add(
            WorkspaceMembership(
                workspace_id=invitation.workspace_id,
                user_id=user.id,
                role=role.key,
                role_id=invitation.role_id,
                status="active",
                joined_at=now,
                invited_by=invitation.invited_by,
            )
        )
    elif not already_member:
        existing.status = "active"
        existing.suspended_at = None
        existing.role = role.key
        existing.role_id = invitation.role_id
        existing.authorization_version += 1
    invitation.status = "accepted"
    invitation.accepted_at = now
    session.add(
        AuditLog(
            workspace_id=invitation.workspace_id,
            actor_id=user.id,
            actor_type=principal.principal_type,
            action="invitation.accepted",
            resource_type="workspace_invitation",
            resource_id=invitation.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace invitation accepted",
            metadata_={},
            created_at=now,
        )
    )
    if not already_member:
        session.add(
            OutboxEvent(
                workspace_id=invitation.workspace_id,
                event_type="workspace.member_added",
                aggregate_type="workspace_membership",
                aggregate_id=existing.id if existing is not None else user.id,
                payload={"membership_status": "active"},
                status="pending",
                attempt_count=0,
                available_at=now,
            )
        )
    await session.commit()
    return {
        "data": {
            "workspace_id": str(invitation.workspace_id),
            "status": "accepted",
            "already_accepted": already_member,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@accept_router.post("/{invitation_id}/accept")
async def accept_pending_invitation(
    invitation_id: UUID,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    user = await _verified_invitation_user(principal, session)
    invitation = await session.scalar(
        select(WorkspaceInvitation).where(WorkspaceInvitation.id == invitation_id).with_for_update()
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if user.email.casefold() != invitation.email.casefold():
        raise HTTPException(
            status_code=403,
            detail="Authenticated identity does not match the invitation",
        )
    existing = await session.scalar(
        select(WorkspaceMembership)
        .where(
            WorkspaceMembership.workspace_id == invitation.workspace_id,
            WorkspaceMembership.user_id == user.id,
        )
        .with_for_update()
    )
    if invitation.status == "accepted":
        if existing is not None and existing.status == "active" and existing.suspended_at is None:
            return {
                "data": {
                    "workspace_id": str(invitation.workspace_id),
                    "status": "accepted",
                    "already_accepted": True,
                },
                "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
            }
        raise HTTPException(status_code=409, detail="Invitation is no longer available")
    if invitation.status != "pending" or invitation.expires_at <= datetime.now(UTC):
        raise HTTPException(status_code=404, detail="Invitation not found")

    workspace = await session.scalar(
        select(Workspace).where(Workspace.id == invitation.workspace_id).with_for_update()
    )
    role = await session.get(Role, invitation.role_id)
    if (
        workspace is None
        or workspace.deleted_at is not None
        or workspace.status != "active"
        or role is None
        or role.workspace_id not in (None, workspace.id)
    ):
        raise HTTPException(status_code=404, detail="Invitation not found")

    existing = await session.scalar(
        select(WorkspaceMembership)
        .where(
            WorkspaceMembership.workspace_id == invitation.workspace_id,
            WorkspaceMembership.user_id == user.id,
        )
        .with_for_update()
    )
    now = datetime.now(UTC)
    already_member = (
        existing is not None and existing.status == "active" and existing.suspended_at is None
    )
    if not already_member:
        await _ensure_active_member_capacity(workspace, session)
    if existing is None:
        session.add(
            WorkspaceMembership(
                workspace_id=invitation.workspace_id,
                user_id=user.id,
                role=role.key,
                role_id=invitation.role_id,
                status="active",
                joined_at=now,
                invited_by=invitation.invited_by,
            )
        )
    elif not already_member:
        existing.status = "active"
        existing.suspended_at = None
        existing.role = role.key
        existing.role_id = invitation.role_id
        existing.authorization_version += 1

    invitation.status = "accepted"
    invitation.accepted_at = now
    session.add(
        AuditLog(
            workspace_id=invitation.workspace_id,
            actor_id=user.id,
            actor_type=principal.principal_type,
            action="invitation.accepted",
            resource_type="workspace_invitation",
            resource_id=invitation.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace invitation accepted",
            metadata_={},
            created_at=now,
        )
    )
    if not already_member:
        session.add(
            OutboxEvent(
                workspace_id=invitation.workspace_id,
                event_type="workspace.member_added",
                aggregate_type="workspace_membership",
                aggregate_id=existing.id if existing is not None else user.id,
                payload={"membership_status": "active"},
                status="pending",
                attempt_count=0,
                available_at=now,
            )
        )
    await session.commit()
    return {
        "data": {
            "workspace_id": str(invitation.workspace_id),
            "status": "accepted",
            "already_accepted": already_member,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@accept_router.post("/{invitation_id}/reject")
async def reject_pending_invitation(
    invitation_id: UUID,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    user = await _verified_invitation_user(principal, session)
    invitation = await session.scalar(
        select(WorkspaceInvitation).where(WorkspaceInvitation.id == invitation_id).with_for_update()
    )
    if invitation is None or user.email.casefold() != invitation.email.casefold():
        raise HTTPException(status_code=404, detail="Invitation not found")
    if invitation.status == "rejected":
        return {
            "data": {"status": "rejected", "already_rejected": True},
            "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
        }
    if invitation.status != "pending" or invitation.expires_at <= datetime.now(UTC):
        raise HTTPException(status_code=409, detail="Invitation is no longer available")

    invitation.status = "rejected"
    invitation.rejected_at = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=invitation.workspace_id,
            actor_id=user.id,
            actor_type=principal.principal_type,
            action="invitation.rejected",
            resource_type="workspace_invitation",
            resource_id=invitation.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace invitation rejected",
            metadata_={},
            created_at=invitation.rejected_at,
        )
    )
    await session.commit()
    return {
        "data": {"status": "rejected", "already_rejected": False},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


class InvitationCreate(BaseModel):
    email: EmailStr
    role_key: str = Field(
        pattern=r"^(owner|administrator|data_engineer|analyst|ai_developer|viewer)$"
    )


def _require_role_assignment_authority(
    role: Role,
    context: WorkspaceContext,
) -> None:
    if role.key == "owner" and (context.role is None or context.role.key != "owner"):
        raise HTTPException(
            status_code=403,
            detail="Only a workspace owner may grant the owner role",
        )


@router.get("/invitations")
async def list_invitations(
    context: WorkspaceContext = Depends(require_workspace_permission("members.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = list(
        (
            await session.execute(
                select(WorkspaceInvitation).where(
                    WorkspaceInvitation.workspace_id == context.workspace.id,
                    WorkspaceInvitation.status == "pending",
                )
            )
        ).scalars()
    )
    return {
        "data": [
            {
                "id": str(row.id),
                "email": row.email,
                "status": row.status,
                "expires_at": row.expires_at.isoformat(),
            }
            for row in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/invitations", status_code=201)
async def create_invitation(
    payload: InvitationCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("members.invite")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _lock_active_workspace(context, session)
    if context.membership is None:
        raise HTTPException(status_code=403, detail="Invitations require a user membership")
    role = await session.scalar(
        select(Role).where(Role.workspace_id.is_(None), Role.key == payload.role_key)
    )
    if role is None:
        raise HTTPException(status_code=422, detail="Unknown workspace role")
    _require_role_assignment_authority(role, context)
    existing = await session.scalar(
        select(WorkspaceInvitation).where(
            WorkspaceInvitation.workspace_id == context.workspace.id,
            WorkspaceInvitation.email == str(payload.email).lower(),
            WorkspaceInvitation.status == "pending",
            WorkspaceInvitation.expires_at > datetime.now(UTC),
        )
    )
    if existing is None:
        try:
            member_limit = configured_member_limit(context.workspace)
        except ValueError as exc:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "WORKSPACE_LIMITS_INVALID",
                    "message": "Workspace member limits are invalid.",
                },
            ) from exc
        if member_limit is not None:
            active_count = int(
                await session.scalar(
                    select(func.count(WorkspaceMembership.id)).where(
                        WorkspaceMembership.workspace_id == context.workspace.id,
                        WorkspaceMembership.status == "active",
                        WorkspaceMembership.suspended_at.is_(None),
                    )
                )
                or 0
            )
            pending_count = int(
                await session.scalar(
                    select(func.count(WorkspaceInvitation.id)).where(
                        WorkspaceInvitation.workspace_id == context.workspace.id,
                        WorkspaceInvitation.status == "pending",
                        WorkspaceInvitation.expires_at > datetime.now(UTC),
                    )
                )
                or 0
            )
            if active_count + pending_count >= member_limit:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "WORKSPACE_MEMBER_LIMIT_REACHED",
                        "message": "This workspace has reached its member and invitation limit.",
                    },
                )
    if existing is not None:
        raw_token = token_urlsafe(32)
        existing.token_hash = sha256(raw_token.encode("utf-8")).hexdigest()
        existing.expires_at = datetime.now(UTC) + timedelta(days=7)
        existing.accepted_at = None
        existing.revoked_at = None
        await session.commit()
        await session.refresh(existing)
        inviter = await session.get(User, context.membership.user_id)
        email_delivered = await send_workspace_invitation(
            recipient=str(payload.email).lower(),
            inviter_name=inviter.display_name if inviter else "A workspace administrator",
            workspace_name=context.workspace.name,
            role_name=role.name,
            raw_token=raw_token,
            expires_at=existing.expires_at.isoformat(),
        )
        return {
            "data": {
                "id": str(existing.id),
                "email": str(payload.email).lower(),
                "status": "pending",
                "expires_at": existing.expires_at.isoformat(),
                "email_delivery": "sent" if email_delivered else "failed",
                "message": "The active invitation was renewed and emailed.",
            },
            "meta": {"request_id": context.correlation_id},
        }
    raw_token = token_urlsafe(32)
    token_hash = sha256(raw_token.encode("utf-8")).hexdigest()
    row = WorkspaceInvitation(
        workspace_id=context.workspace.id,
        email=str(payload.email).lower(),
        role_id=role.id,
        token_hash=token_hash,
        invited_by=context.membership.user_id,
        status="pending",
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    inviter = await session.get(User, context.membership.user_id)
    email_delivered = await send_workspace_invitation(
        recipient=str(payload.email).lower(),
        inviter_name=inviter.display_name if inviter else "A workspace administrator",
        workspace_name=context.workspace.name,
        role_name=role.name,
        raw_token=raw_token,
        expires_at=row.expires_at.isoformat(),
    )
    return {
        "data": {
            "id": str(row.id),
            "email": row.email,
            "status": row.status,
            "expires_at": row.expires_at.isoformat(),
            "email_delivery": "sent" if email_delivered else "failed",
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.delete("/invitations/{invitation_id}", status_code=204)
async def revoke_invitation(
    invitation_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("members.update")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    row = await session.scalar(
        select(WorkspaceInvitation).where(
            WorkspaceInvitation.id == invitation_id,
            WorkspaceInvitation.workspace_id == context.workspace.id,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    row.status = "revoked"
    row.revoked_at = datetime.now(UTC)
    await session.commit()


class MembershipUpdate(BaseModel):
    role_key: str | None = Field(
        default=None,
        pattern=r"^(owner|administrator|data_engineer|analyst|ai_developer|viewer)$",
    )
    status: Literal["active", "suspended"] | None = None

    @model_validator(mode="after")
    def require_a_change(self) -> "MembershipUpdate":
        if self.role_key is None and self.status is None:
            raise ValueError("At least one membership field must be provided")
        return self


async def _lock_active_workspace(
    context: WorkspaceContext,
    session: AsyncSession,
) -> None:
    workspace = await session.scalar(
        select(Workspace)
        .where(
            Workspace.id == context.workspace.id,
            Workspace.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    if workspace.status != "active":
        raise HTTPException(status_code=403, detail="Workspace is unavailable")


async def _membership_role(
    membership: WorkspaceMembership,
    workspace_id: UUID,
    session: AsyncSession,
) -> Role:
    if membership.role_id is not None:
        role = await session.scalar(
            select(Role).where(
                Role.id == membership.role_id,
                or_(Role.workspace_id.is_(None), Role.workspace_id == workspace_id),
            )
        )
    else:
        role = await session.scalar(
            select(Role).where(
                Role.workspace_id.is_(None),
                Role.key == membership.role,
            )
        )
    if role is None:
        raise HTTPException(status_code=409, detail="Member role is unavailable")
    return role


async def _active_owner_count(
    workspace_id: UUID,
    excluding_membership_id: UUID,
    session: AsyncSession,
) -> int:
    count = await session.scalar(
        select(func.count(WorkspaceMembership.id))
        .outerjoin(
            Role,
            and_(
                Role.id == WorkspaceMembership.role_id,
                or_(Role.workspace_id.is_(None), Role.workspace_id == workspace_id),
            ),
        )
        .where(
            WorkspaceMembership.workspace_id == workspace_id,
            WorkspaceMembership.id != excluding_membership_id,
            WorkspaceMembership.status == "active",
            WorkspaceMembership.suspended_at.is_(None),
            or_(
                Role.key == "owner",
                and_(
                    Role.id.is_(None),
                    WorkspaceMembership.role_id.is_(None),
                    WorkspaceMembership.role == "owner",
                ),
            ),
        )
    )
    return int(count or 0)


def _record_membership_audit(
    context: WorkspaceContext,
    membership: WorkspaceMembership,
    action: str,
    summary: str,
) -> AuditLog:
    session_actor_id = context.membership.user_id if context.membership else None
    return AuditLog(
        workspace_id=context.workspace.id,
        actor_id=session_actor_id,
        actor_type=context.principal.principal_type,
        action=action,
        resource_type="workspace_membership",
        resource_id=membership.id,
        outcome="success",
        request_id=context.correlation_id,
        change_summary=summary,
        metadata_={},
        created_at=datetime.now(UTC),
    )


@router.get("/members")
async def list_members(
    context: WorkspaceContext = Depends(require_workspace_permission("members.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    result = await session.execute(
        select(WorkspaceMembership, User, Role)
        .join(User, User.id == WorkspaceMembership.user_id)
        .outerjoin(Role, Role.id == WorkspaceMembership.role_id)
        .where(
            WorkspaceMembership.workspace_id == context.workspace.id,
            WorkspaceMembership.status != "removed",
        )
        .order_by(WorkspaceMembership.joined_at, WorkspaceMembership.id)
    )
    rows = result.all()
    return {
        "data": [
            {
                "id": str(membership.id),
                "user_id": str(user.id),
                "email": user.email,
                "display_name": user.display_name,
                "role_key": role.key if role else membership.role,
                "status": membership.status,
                "joined_at": membership.joined_at.isoformat(),
                "suspended_at": (
                    membership.suspended_at.isoformat() if membership.suspended_at else None
                ),
                "authorization_version": membership.authorization_version,
            }
            for membership, user, role in rows
        ],
        "meta": {"request_id": context.correlation_id},
    }


def _require_owner_management_authority(role: Role, context: WorkspaceContext) -> None:
    if role.key == "owner" and (context.role is None or context.role.key != "owner"):
        raise HTTPException(status_code=403, detail="Only a workspace owner may manage an owner")


@router.patch("/members/{membership_id}")
async def update_member(
    membership_id: UUID,
    payload: MembershipUpdate,
    context: WorkspaceContext = Depends(require_workspace_permission("members.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _lock_active_workspace(context, session)
    membership = await session.scalar(
        select(WorkspaceMembership)
        .where(
            WorkspaceMembership.id == membership_id,
            WorkspaceMembership.workspace_id == context.workspace.id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Workspace member not found")
    if membership.status == "removed":
        raise HTTPException(status_code=409, detail="Removed members must be invited again")

    current_role = await _membership_role(membership, context.workspace.id, session)
    _require_owner_management_authority(current_role, context)
    next_role = current_role
    if payload.role_key is not None:
        next_role = await session.scalar(
            select(Role).where(
                Role.workspace_id.is_(None),
                Role.key == payload.role_key,
            )
        )
        if next_role is None:
            raise HTTPException(status_code=422, detail="Unknown workspace role")
        _require_role_assignment_authority(next_role, context)

    next_status = payload.status or membership.status
    current_is_active_owner = (
        current_role.key == "owner"
        and membership.status == "active"
        and membership.suspended_at is None
    )
    next_is_active_owner = next_role.key == "owner" and next_status == "active"
    if current_is_active_owner and not next_is_active_owner:
        remaining_owners = await _active_owner_count(
            context.workspace.id,
            membership.id,
            session,
        )
        if remaining_owners == 0:
            raise HTTPException(status_code=409, detail="A workspace must retain an active owner")

    changes: list[str] = []
    if payload.role_key is not None and current_role.key != next_role.key:
        membership.role = next_role.key
        membership.role_id = next_role.id
        changes.append(f"role changed to {next_role.key}")
    if payload.status is not None and membership.status != payload.status:
        membership.status = payload.status
        membership.suspended_at = datetime.now(UTC) if payload.status == "suspended" else None
        changes.append(f"status changed to {payload.status}")
    elif payload.status == "active":
        membership.suspended_at = None

    membership.authorization_version += 1
    session.add(
        _record_membership_audit(
            context,
            membership,
            "membership.updated",
            "; ".join(changes) or "Membership authorization refreshed",
        )
    )
    if membership.status == "suspended":
        session.add(
            OutboxEvent(
                workspace_id=context.workspace.id,
                event_type="workspace.member_removed",
                aggregate_type="workspace_membership",
                aggregate_id=membership.id,
                payload={"membership_status": "suspended"},
                status="pending",
                attempt_count=0,
                available_at=datetime.now(UTC),
            )
        )
    await session.commit()
    return {
        "data": {
            "id": str(membership.id),
            "role_key": next_role.key,
            "status": membership.status,
            "authorization_version": membership.authorization_version,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.delete("/members/{membership_id}", status_code=204)
async def remove_member(
    membership_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("members.remove")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    await _lock_active_workspace(context, session)
    membership = await session.scalar(
        select(WorkspaceMembership)
        .where(
            WorkspaceMembership.id == membership_id,
            WorkspaceMembership.workspace_id == context.workspace.id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Workspace member not found")
    if membership.status == "removed":
        return

    role = await _membership_role(membership, context.workspace.id, session)
    _require_owner_management_authority(role, context)
    if role.key == "owner" and membership.status == "active" and membership.suspended_at is None:
        remaining_owners = await _active_owner_count(
            context.workspace.id,
            membership.id,
            session,
        )
        if remaining_owners == 0:
            raise HTTPException(status_code=409, detail="A workspace must retain an active owner")

    membership.status = "removed"
    membership.suspended_at = None
    membership.authorization_version += 1
    session.add(
        _record_membership_audit(
            context,
            membership,
            "membership.removed",
            "Workspace membership removed",
        )
    )
    session.add(
        OutboxEvent(
            workspace_id=context.workspace.id,
            event_type="workspace.member_removed",
            aggregate_type="workspace_membership",
            aggregate_id=membership.id,
            payload={"membership_status": "removed"},
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
    )
    await session.commit()
