from collections.abc import Mapping
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import ValidationError
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from ....core.auth import Principal, get_principal
from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog, OutboxEvent
from ....models.auth import WorkspaceInvitation
from ....models.connector import DataSource
from ....models.core import User, Workspace, WorkspaceMembership
from ....models.dataset import Dataset
from ....models.pipeline import Pipeline, PipelineRun
from ....repositories.workspaces import WorkspaceRepository
from ....schemas.common import PaginatedResponse, Pagination, ResponseMeta
from ....schemas.workspaces import (
    WorkspaceCreate,
    WorkspaceOnboardingPreferences,
    WorkspaceOnboardingStateResponse,
    WorkspaceOnboardingStepUpdate,
    WorkspaceReadinessBlocker,
    WorkspaceReadinessResponse,
    WorkspaceResponse,
    WorkspaceSetupState,
    WorkspaceUpdate,
)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


def _workspace_setup_state(workspace: Workspace) -> WorkspaceSetupState:
    raw_setup = workspace.settings.get("workspace_setup")
    if raw_setup is None:
        return WorkspaceSetupState()
    if not isinstance(raw_setup, Mapping):
        raise HTTPException(
            status_code=409,
            detail={
                "code": "WORKSPACE_SETUP_INVALID",
                "message": "Workspace setup state is invalid. Contact a workspace administrator.",
            },
        )
    try:
        return WorkspaceSetupState.model_validate(raw_setup)
    except ValidationError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "WORKSPACE_SETUP_INVALID",
                "message": "Workspace setup state is invalid. Contact a workspace administrator.",
            },
        ) from exc


def _save_workspace_setup(workspace: Workspace, setup: WorkspaceSetupState) -> None:
    settings = dict(workspace.settings)
    settings["workspace_setup"] = setup.model_dump(mode="json")
    workspace.settings = settings


def _require_workspace_owner(context: WorkspaceContext) -> WorkspaceMembership:
    membership = context.membership
    if membership is None or context.role is None or context.role.key != "owner":
        raise HTTPException(status_code=403, detail="Workspace owner membership required")
    return membership


async def _workspace_readiness(
    context: WorkspaceContext,
    session: AsyncSession,
) -> WorkspaceReadinessResponse:
    membership = _require_workspace_owner(context)
    workspace = context.workspace
    setup = _workspace_setup_state(workspace)
    blockers: list[WorkspaceReadinessBlocker] = []

    if (
        len(workspace.name.strip()) < 2
        or len(workspace.slug) < 2
        or workspace.deleted_at is not None
        or workspace.status != "active"
    ):
        blockers.append(
            WorkspaceReadinessBlocker(
                step="profile",
                message="Review the workspace profile and confirm the workspace is active.",
            )
        )
    if membership.status != "active" or membership.suspended_at is not None:
        blockers.append(
            WorkspaceReadinessBlocker(
                step="membership",
                message="An active owner membership is required.",
            )
        )
    if not setup.preferences_completed:
        blockers.append(
            WorkspaceReadinessBlocker(
                step="preferences",
                message="Save the workspace preferences before continuing.",
            )
        )
    if setup.team_status == "not_started":
        blockers.append(
            WorkspaceReadinessBlocker(
                step="team",
                message="Invite a teammate or explicitly skip this step.",
            )
        )
    if setup.source_status in {"not_started", "pending"}:
        blockers.append(
            WorkspaceReadinessBlocker(
                step="source",
                message=(
                    "Test the saved data source or explicitly skip this step."
                    if setup.source_status == "pending"
                    else "Connect a data source or explicitly skip this step."
                ),
            )
        )
    elif setup.source_status == "connected":
        source_id = await session.scalar(
            select(DataSource.id).where(
                DataSource.id == setup.source_id,
                DataSource.workspace_id == workspace.id,
                DataSource.status == "active",
                DataSource.last_connection_test_at.is_not(None),
            )
        )
        if source_id is None:
            blockers.append(
                WorkspaceReadinessBlocker(
                    step="source",
                    message=(
                        "The saved source is no longer verified. "
                        "Test it again or skip source setup."
                    ),
                )
            )

    return WorkspaceReadinessResponse(ready=not blockers, blockers=blockers)


@router.get("")
async def list_workspaces(
    request: Request,
    principal: Principal = Depends(get_principal),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    repository = WorkspaceRepository(session)
    if principal.principal_type == "api_key":
        if "workspace.read" not in principal.permission_keys:
            raise HTTPException(status_code=403, detail="Workspace permission required")
        try:
            workspace_id = UUID(principal.workspace_id or "")
        except ValueError:
            rows, total = [], 0
        else:
            workspace = await repository.get(workspace_id)
            matches = workspace is not None and (
                search is None or search.casefold() in workspace.name.casefold()
            )
            rows, total = ([workspace], 1) if matches and workspace else ([], 0)
    else:
        user = await session.scalar(
            select(User).where(
                User.external_identity_id == principal.subject,
                User.identity_issuer == principal.issuer,
            )
        )
        if user is None:
            rows, total = [], 0
        else:
            rows, total = await repository.list_for_user(user.id, page, page_size, search)
    return PaginatedResponse(
        data=[WorkspaceResponse.model_validate(row) for row in rows],
        pagination=Pagination(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=(total + page_size - 1) // page_size,
        ),
        meta=ResponseMeta(request_id=getattr(request.state, "correlation_id", "unknown")),
    ).model_dump(mode="json")


@router.post("", status_code=201)
async def create_workspace(
    payload: WorkspaceCreate,
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if principal.principal_type != "user":
        raise HTTPException(status_code=403, detail="A user identity is required")
    if not principal.email_verified:
        raise HTTPException(
            status_code=403,
            detail="Email verification is required before creating a workspace",
        )
    repository = WorkspaceRepository(session)
    if await repository.get_by_slug(payload.slug):
        raise ConflictError("A workspace with this slug already exists.")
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
            email=(principal.email or f"{principal.subject}@local.invalid").lower(),
            email_verified=principal.email_verified,
            display_name=principal.name or "Platform User",
            status="active",
        )
        session.add(user)
        await session.flush()
    if user.disabled_at is not None or user.status != "active":
        raise HTTPException(status_code=403, detail="Account is disabled")
    settings = dict(payload.settings)
    settings["workspace_setup"] = WorkspaceSetupState().model_dump(mode="json")
    workspace = Workspace(
        **payload.model_dump(exclude={"settings"}),
        settings=settings,
    )
    await repository.add(workspace)
    session.add(
        WorkspaceMembership(
            workspace_id=workspace.id,
            user_id=user.id,
            role="owner",
            status="active",
            joined_at=datetime.now(UTC),
        )
    )
    session.add(
        AuditLog(
            workspace_id=workspace.id,
            actor_type=principal.principal_type,
            action="workspace.created",
            resource_type="workspace",
            resource_id=workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace created",
            metadata={},
            created_at=datetime.now(UTC),
        )
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace.id,
            event_type="workspace.created",
            aggregate_type="workspace",
            aggregate_id=workspace.id,
            payload={"workspace_id": str(workspace.id), "slug": workspace.slug},
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(workspace)
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{workspace_id}")
async def get_workspace(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    workspace = await WorkspaceRepository(session).get(workspace_id)
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{workspace_id}/context")
async def get_workspace_access(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
) -> dict[str, object]:
    permissions = sorted(context.permissions)
    return {
        "data": {
            "workspace_id": str(context.workspace.id),
            "role": context.role.key if context.role else "api_key",
            "permissions": permissions,
            "onboarding_completed": (
                context.membership is None or context.membership.onboarding_completed_at is not None
            ),
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/{workspace_id}/onboarding")
async def get_workspace_onboarding(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
) -> dict[str, object]:
    setup = _workspace_setup_state(context.workspace)
    state = WorkspaceOnboardingStateResponse(
        is_owner=context.role is not None and context.role.key == "owner",
        preferences=setup.preferences,
        preferences_completed=setup.preferences_completed,
        team_status=setup.team_status,
        source_status=setup.source_status,
        source_id=setup.source_id,
    )
    return {
        "data": state.model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.put("/{workspace_id}/onboarding/preferences")
async def update_workspace_onboarding_preferences(
    workspace_id: UUID,
    payload: WorkspaceOnboardingPreferences,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = _require_workspace_owner(context)
    setup = _workspace_setup_state(context.workspace)
    setup.preferences = payload
    setup.preferences_completed = True
    _save_workspace_setup(context.workspace, setup)
    now = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=membership.user_id,
            actor_type=context.principal.principal_type,
            action="workspace.onboarding.preferences.updated",
            resource_type="workspace",
            resource_id=context.workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace onboarding preferences updated",
            metadata_={},
            created_at=now,
        )
    )
    await session.commit()
    return {
        "data": {
            "preferences": setup.preferences.model_dump(mode="json"),
            "preferences_completed": True,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/{workspace_id}/onboarding/steps")
async def update_workspace_onboarding_step(
    workspace_id: UUID,
    payload: WorkspaceOnboardingStepUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = _require_workspace_owner(context)
    setup = _workspace_setup_state(context.workspace)
    if payload.step == "team" and payload.status == "invited":
        invitation_id = await session.scalar(
            select(WorkspaceInvitation.id).where(
                WorkspaceInvitation.workspace_id == context.workspace.id,
                or_(
                    WorkspaceInvitation.status == "accepted",
                    and_(
                        WorkspaceInvitation.status == "pending",
                        WorkspaceInvitation.expires_at > datetime.now(UTC),
                    ),
                ),
            )
        )
        if invitation_id is None:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "WORKSPACE_INVITATION_REQUIRED",
                    "message": "Create a workspace invitation or skip team setup.",
                },
            )
        setup.team_status = "invited"
    elif payload.step == "team":
        setup.team_status = "skipped"
    elif payload.status == "skipped":
        setup.source_status = "skipped"
        setup.source_id = None
    else:
        source = await session.scalar(
            select(DataSource).where(
                DataSource.id == payload.source_id,
                DataSource.workspace_id == context.workspace.id,
            )
        )
        if source is None:
            raise ResourceNotFound("The requested data source was not found.")
        if payload.status == "connected":
            if source.status != "active" or source.last_connection_test_at is None:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "WORKSPACE_SOURCE_NOT_TESTED",
                        "message": "Test the selected data source before completing setup.",
                    },
                )
            setup.source_status = "connected"
        elif payload.status == "pending":
            setup.source_status = "pending"
        else:
            raise HTTPException(
                status_code=422,
                detail="Source setup must be pending or connected.",
            )
        setup.source_id = payload.source_id

    _save_workspace_setup(context.workspace, setup)
    now = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=membership.user_id,
            actor_type=context.principal.principal_type,
            action="workspace.onboarding.step.updated",
            resource_type="workspace",
            resource_id=context.workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary=f"Workspace onboarding step updated: {payload.step}",
            metadata_={},
            created_at=now,
        )
    )
    await session.commit()
    return {
        "data": WorkspaceOnboardingStateResponse(
            is_owner=True,
            preferences=setup.preferences,
            preferences_completed=setup.preferences_completed,
            team_status=setup.team_status,
            source_status=setup.source_status,
            source_id=setup.source_id,
        ).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/{workspace_id}/onboarding/readiness")
async def get_workspace_onboarding_readiness(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    readiness = await _workspace_readiness(context, session)
    return {
        "data": readiness.model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/{workspace_id}/onboarding/complete")
async def complete_workspace_onboarding(
    workspace_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = context.membership
    if membership is None:
        raise HTTPException(status_code=403, detail="A user membership is required")
    if membership.onboarding_completed_at is None:
        if context.role is not None and context.role.key == "owner":
            readiness = await _workspace_readiness(context, session)
            if not readiness.ready:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "WORKSPACE_NOT_READY",
                        "message": "Complete or skip the remaining workspace setup steps.",
                        "blockers": [
                            blocker.model_dump(mode="json") for blocker in readiness.blockers
                        ],
                    },
                )
        completed_at = datetime.now(UTC)
        membership.onboarding_completed_at = completed_at
        session.add(
            AuditLog(
                workspace_id=context.workspace.id,
                actor_id=membership.user_id,
                actor_type=context.principal.principal_type,
                action="workspace.onboarding.completed",
                resource_type="workspace_membership",
                resource_id=membership.id,
                outcome="success",
                request_id=getattr(request.state, "correlation_id", "unknown"),
                change_summary="Workspace onboarding completed",
                metadata_={},
                created_at=completed_at,
            )
        )
        await session.commit()
    return {
        "data": {"workspace_id": str(workspace_id), "onboarding_completed": True},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{workspace_id}/summary")
async def get_workspace_summary(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    permissions = context.permissions

    async def count(statement: Select[tuple[int]]) -> int:
        return int((await session.execute(statement)).scalar_one())

    summary: dict[str, int | None] = {
        "data_sources": None,
        "pipelines": None,
        "datasets": None,
        "pipeline_runs": None,
        "failed_runs": None,
    }
    if "data_sources.read" in permissions:
        summary["data_sources"] = await count(
            select(func.count())
            .select_from(DataSource)
            .where(
                DataSource.workspace_id == workspace_id,
                DataSource.deleted_at.is_(None),
            )
        )
    if "pipelines.read" in permissions:
        summary["pipelines"] = await count(
            select(func.count())
            .select_from(Pipeline)
            .where(
                Pipeline.workspace_id == workspace_id,
                Pipeline.deleted_at.is_(None),
            )
        )
        summary["pipeline_runs"] = await count(
            select(func.count())
            .select_from(PipelineRun)
            .where(PipelineRun.workspace_id == workspace_id)
        )
        summary["failed_runs"] = await count(
            select(func.count())
            .select_from(PipelineRun)
            .where(
                PipelineRun.workspace_id == workspace_id,
                PipelineRun.status == "failed",
            )
        )
    if "datasets.read" in permissions:
        summary["datasets"] = await count(
            select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace_id)
        )
    return {
        "data": summary,
        "meta": {"request_id": context.correlation_id},
    }


@router.patch("/{workspace_id}")
async def update_workspace(
    workspace_id: UUID,
    payload: WorkspaceUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if {"name", "description"} & payload.model_fields_set:
        workspace = await session.scalar(
            select(Workspace).where(Workspace.id == workspace_id).with_for_update()
        )
    else:
        workspace = await WorkspaceRepository(session).get(workspace_id)
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates:
        if payload.name is None or len(payload.name.strip()) < 2:
            raise HTTPException(
                status_code=422, detail="Enter a workspace name with at least two characters."
            )
        updates["name"] = payload.name.strip()
    changed_profile_fields = [
        field
        for field in ("name", "description")
        if field in updates and getattr(workspace, field) != updates[field]
    ]
    if "settings" in updates:
        incoming_settings = payload.settings
        if incoming_settings is None:
            raise HTTPException(status_code=422, detail="Workspace settings must be an object.")
        settings = dict(incoming_settings)
        settings.pop("workspace_setup", None)
        setup = workspace.settings.get("workspace_setup")
        if setup is not None:
            settings["workspace_setup"] = setup
        updates["settings"] = settings
    for field, value in updates.items():
        setattr(workspace, field, value)
    if changed_profile_fields:
        session.add(
            AuditLog(
                workspace_id=workspace_id,
                actor_id=context.membership.user_id if context.membership else None,
                actor_type=context.principal.principal_type,
                action="workspace.profile.updated",
                resource_type="workspace",
                resource_id=workspace_id,
                outcome="success",
                request_id=getattr(request.state, "correlation_id", None),
                change_summary="Workspace profile updated.",
                metadata_={"changed_fields": changed_profile_fields},
                created_at=datetime.now(UTC),
            )
        )
    await session.commit()
    await session.refresh(workspace)
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
