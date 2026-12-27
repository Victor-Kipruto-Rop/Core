import asyncio
from collections.abc import Mapping
from datetime import UTC, datetime
from secrets import token_urlsafe
from typing import cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from platform_shared import get_settings
from pydantic import ValidationError
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from ....core.auth import Principal, get_principal
from ....core.credential_crypto import CredentialCryptoError, encrypt_credential_value
from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....core.workspace_limits import configured_member_limit
from ....database.session import get_db_session
from ....models.audit import AuditLog, OutboxEvent
from ....models.auth import CredentialVersion, Role, WorkspaceInvitation
from ....models.connector import Credential, DataSource
from ....models.core import User, Workspace, WorkspaceMembership
from ....models.dataset import Dataset
from ....models.pipeline import Pipeline, PipelineRun
from ....models.project import Project
from ....models.vector import EmbeddingUsage
from ....rag.connection import (
    ProviderConnectionError,
    ProviderCredentialInput,
    ProviderSelectionInput,
    WorkspaceAISelection,
    WorkspaceModel,
    discover_models,
)
from ....rag.providers import ChatMessage, LLMProviderError, stream_chat
from ....repositories.workspaces import WorkspaceRepository
from ....schemas.common import PaginatedResponse, Pagination, ResponseMeta
from ....schemas.workspaces import (
    WorkspaceAIConnectionStatus,
    WorkspaceCreate,
    WorkspaceDeleteRequest,
    WorkspaceLimitsUpdate,
    WorkspaceOnboardingPreferences,
    WorkspaceOnboardingStateResponse,
    WorkspaceOnboardingStepUpdate,
    WorkspaceOwnershipTransferRequest,
    WorkspaceReadinessBlocker,
    WorkspaceReadinessResponse,
    WorkspaceResponse,
    WorkspaceSetupState,
    WorkspaceStatusUpdate,
    WorkspaceUpdate,
    WorkspaceUsageResponse,
)
from ....vector.usage import workspace_embedding_quota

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


def _ai_status(setup: WorkspaceSetupState) -> WorkspaceAIConnectionStatus | None:
    selection = setup.ai_selection
    if selection is None:
        return None
    return WorkspaceAIConnectionStatus(
        provider=selection.provider,
        model=selection.model,
        verified_at=selection.verified_at,
    )


def _save_workspace_setup(workspace: Workspace, setup: WorkspaceSetupState) -> None:
    settings = dict(workspace.settings)
    settings["workspace_setup"] = setup.model_dump(mode="json")
    workspace.settings = settings


def _require_workspace_owner(context: WorkspaceContext) -> WorkspaceMembership:
    membership = context.membership
    if membership is None or context.role is None or context.role.key != "owner":
        raise HTTPException(status_code=403, detail="Workspace owner membership required")
    return membership


def _workspace_member_limit(workspace: Workspace) -> int | None:
    try:
        return configured_member_limit(workspace)
    except ValueError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "WORKSPACE_LIMITS_INVALID",
                "message": "Workspace limits are invalid. Contact a workspace administrator.",
            },
        ) from exc


def _require_workspace_owner_permission(
    context: WorkspaceContext,
    permission: str,
) -> WorkspaceMembership:
    membership = _require_workspace_owner(context)
    if permission not in context.permissions:
        raise HTTPException(status_code=403, detail="Workspace permission required")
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
        or (
            workspace.workspace_type == "organization"
            and (
                not isinstance(workspace.organization_profile, Mapping)
                or len(str(workspace.organization_profile.get("organization_name", "")).strip()) < 2
            )
        )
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
    project_id = await session.scalar(
        select(Project.id).where(Project.workspace_id == workspace.id).limit(1)
    )
    if project_id is None:
        blockers.append(
            WorkspaceReadinessBlocker(
                step="project",
                message="Create the first project before completing onboarding.",
            )
        )
    raw_onboarding = workspace.settings.get("onboarding")
    provider: object | None = None
    if isinstance(raw_onboarding, dict):
        provider = cast(Mapping[str, object], raw_onboarding).get("infrastructure_provider")
    if provider not in {"minio", "aws_s3", "cloudflare_r2"}:
        blockers.append(
            WorkspaceReadinessBlocker(
                step="infrastructure",
                message="Choose an infrastructure provider before continuing.",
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
    settings["workspace_setup"] = WorkspaceSetupState(ai_workspace_only=True).model_dump(
        mode="json"
    )
    workspace = Workspace(
        **payload.model_dump(exclude={"settings", "organization_profile"}),
        organization_profile=(
            payload.organization_profile.model_dump(mode="json")
            if payload.organization_profile is not None
            else None
        ),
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


@router.get("/{workspace_id}/lifecycle")
async def get_workspace_lifecycle(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(
        require_workspace_permission("workspace.read", allow_suspended=True)
    ),
) -> dict[str, object]:
    is_owner = context.role is not None and context.role.key == "owner"
    return {
        "data": {
            "workspace_id": str(context.workspace.id),
            "status": context.workspace.status,
            "is_owner": is_owner,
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
        ai_connection_enabled=get_settings().rag_llm_external_authorized,
        ai_connection=_ai_status(setup),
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
            ai_connection_enabled=get_settings().rag_llm_external_authorized,
            ai_connection=_ai_status(setup),
            preferences=setup.preferences,
            preferences_completed=setup.preferences_completed,
            team_status=setup.team_status,
            source_status=setup.source_status,
            source_id=setup.source_id,
        ).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


def _require_provider_setup(context: WorkspaceContext) -> WorkspaceMembership:
    membership = _require_workspace_owner(context)
    if not get_settings().rag_llm_external_authorized:
        raise HTTPException(
            503,
            detail={
                "code": "WORKSPACE_AI_NOT_ENABLED",
                "message": "AI provider connections are not enabled on this Core installation.",
            },
        )
    return membership


@router.post("/{workspace_id}/onboarding/ai/models")
async def list_workspace_ai_models(
    workspace_id: UUID,
    payload: ProviderCredentialInput,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
) -> dict[str, object]:
    _require_provider_setup(context)
    try:
        models = await discover_models(payload.provider, payload.api_key.get_secret_value())
    except ProviderConnectionError as exc:
        raise HTTPException(
            422, detail={"code": "WORKSPACE_AI_CATALOG_UNAVAILABLE", "message": str(exc)}
        ) from None
    return {"data": models, "meta": {"request_id": context.correlation_id}}


@router.put("/{workspace_id}/onboarding/ai")
async def connect_workspace_ai(
    workspace_id: UUID,
    payload: ProviderSelectionInput,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = _require_provider_setup(context)
    key = payload.api_key.get_secret_value()
    try:
        models = await discover_models(payload.provider, key)
        if payload.model not in models:
            raise ProviderConnectionError("Choose a text model returned for this API key.")
        config = get_settings().model_copy(
            update={
                "rag_llm_timeout_seconds": 8,
                "rag_llm_max_output_tokens": 128,
                "rag_llm_max_retries": 0,
            }
        )
        has_text = False
        completed = False
        async with asyncio.timeout(9):
            async for event in stream_chat(
                [ChatMessage("user", "Respond with the single word Ready.")],
                settings=config,
                external_content_authorized=True,
                workspace_model=WorkspaceModel(payload.provider, payload.model, key),
            ):
                has_text = has_text or bool(event.content.strip())
                completed = completed or event.completion is not None
        if not has_text or not completed:
            raise ProviderConnectionError("The provider did not return a complete text response.")
    except (ProviderConnectionError, LLMProviderError, TimeoutError):
        raise HTTPException(
            422,
            detail={
                "code": "WORKSPACE_AI_MODEL_NOT_VERIFIED",
                "message": (
                    "The selected model did not pass the connection test. "
                    "Check your key, project permissions and provider usage limits."
                ),
            },
        ) from None
    workspace = await session.scalar(
        select(Workspace)
        .where(Workspace.id == workspace_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    setup = _workspace_setup_state(workspace)
    now = datetime.now(UTC)
    credential = Credential(
        workspace_id=workspace.id,
        name=f"Workspace AI ({payload.provider})",
        credential_type=f"workspace-ai-{payload.provider}",
        secret_reference=f"encrypted://credential/{token_urlsafe(16)}",
        status="active",
    )
    session.add(credential)
    await session.flush()
    try:
        encrypted, key_version = await encrypt_credential_value(key, workspace.id, credential.id)
    except CredentialCryptoError:
        await session.rollback()
        raise HTTPException(503, "The credential vault is unavailable.") from None
    credential.encryption_key_version = key_version
    session.add(
        CredentialVersion(
            workspace_id=workspace.id,
            credential_id=credential.id,
            version_number=1,
            encrypted_payload=encrypted,
            encryption_key_version=key_version,
            created_by=membership.user_id,
            created_at=now,
        )
    )
    if setup.ai_selection is not None:
        await session.execute(
            update(Credential)
            .where(
                Credential.id == setup.ai_selection.credential_id,
                Credential.workspace_id == workspace.id,
                Credential.credential_type == f"workspace-ai-{setup.ai_selection.provider}",
            )
            .values(status="disabled")
        )
    setup.ai_selection = WorkspaceAISelection(
        provider=payload.provider, model=payload.model, credential_id=credential.id, verified_at=now
    )
    _save_workspace_setup(workspace, setup)
    session.add(
        AuditLog(
            workspace_id=workspace.id,
            actor_id=membership.user_id,
            actor_type=context.principal.principal_type,
            action="workspace.ai.model_verified",
            resource_type="workspace",
            resource_id=workspace.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Workspace AI provider and model verified",
            metadata_={"provider": payload.provider, "model": payload.model},
            created_at=now,
        )
    )
    await session.commit()
    status = _ai_status(setup)
    assert status is not None
    return {"data": status.model_dump(mode="json"), "meta": {"request_id": context.correlation_id}}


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


@router.get("/{workspace_id}/usage")
async def get_workspace_usage(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    workspace = context.workspace
    month_start = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    async def count(statement: Select[tuple[int]]) -> int:
        return int((await session.execute(statement)).scalar_one())

    active_members = await count(
        select(func.count())
        .select_from(WorkspaceMembership)
        .where(
            WorkspaceMembership.workspace_id == workspace.id,
            WorkspaceMembership.status == "active",
            WorkspaceMembership.suspended_at.is_(None),
        )
    )
    pending_invitations = await count(
        select(func.count())
        .select_from(WorkspaceInvitation)
        .where(
            WorkspaceInvitation.workspace_id == workspace.id,
            WorkspaceInvitation.status == "pending",
            WorkspaceInvitation.expires_at > datetime.now(UTC),
        )
    )
    data_sources = await count(
        select(func.count())
        .select_from(DataSource)
        .where(DataSource.workspace_id == workspace.id, DataSource.deleted_at.is_(None))
    )
    pipelines = await count(
        select(func.count())
        .select_from(Pipeline)
        .where(Pipeline.workspace_id == workspace.id, Pipeline.deleted_at.is_(None))
    )
    datasets = await count(
        select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace.id)
    )
    embedding_usage = (
        await session.execute(
            select(
                func.coalesce(func.sum(EmbeddingUsage.input_tokens), 0),
                func.coalesce(func.sum(EmbeddingUsage.cost_micros), 0),
            ).where(
                EmbeddingUsage.workspace_id == workspace.id,
                EmbeddingUsage.created_at >= month_start,
                EmbeddingUsage.status.in_(("reserved", "completed", "unknown")),
            )
        )
    ).one()
    embedding_tokens = int(embedding_usage[0])
    embedding_cost = int(embedding_usage[1])
    token_limit, budget_micros = workspace_embedding_quota(workspace)
    usage = WorkspaceUsageResponse(
        active_members=active_members,
        pending_invitations=pending_invitations,
        data_sources=data_sources,
        pipelines=pipelines,
        datasets=datasets,
        embedding_tokens_this_month=embedding_tokens,
        embedding_cost_micros_this_month=embedding_cost,
        max_members=_workspace_member_limit(workspace),
        monthly_embedding_token_limit=token_limit,
        monthly_embedding_budget_micros=budget_micros,
    )
    return {"data": usage.model_dump(mode="json"), "meta": {"request_id": context.correlation_id}}


@router.put("/{workspace_id}/limits")
async def update_workspace_limits(
    workspace_id: UUID,
    payload: WorkspaceLimitsUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = _require_workspace_owner_permission(context, "workspace.update")
    workspace = await session.scalar(
        select(Workspace)
        .where(Workspace.id == context.workspace.id, Workspace.deleted_at.is_(None))
        .with_for_update()
    )
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    settings = dict(workspace.settings)
    raw_current_limits = settings.get("limits", {})
    if not isinstance(raw_current_limits, dict) or not all(
        isinstance(key, str) for key in cast(dict[object, object], raw_current_limits)
    ):
        raise HTTPException(status_code=409, detail="Workspace limits are invalid.")
    current_limits: dict[str, object] = {}
    for key, value in cast(dict[object, object], raw_current_limits).items():
        if isinstance(key, str):
            current_limits[key] = value
    if payload.max_members is not None:
        active_members = int(
            await session.scalar(
                select(func.count(WorkspaceMembership.id)).where(
                    WorkspaceMembership.workspace_id == workspace.id,
                    WorkspaceMembership.status == "active",
                    WorkspaceMembership.suspended_at.is_(None),
                )
            )
            or 0
        )
        pending_invitations = int(
            await session.scalar(
                select(func.count(WorkspaceInvitation.id)).where(
                    WorkspaceInvitation.workspace_id == workspace.id,
                    WorkspaceInvitation.status == "pending",
                    WorkspaceInvitation.expires_at > datetime.now(UTC),
                )
            )
            or 0
        )
        if payload.max_members < active_members + pending_invitations:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "WORKSPACE_MEMBER_LIMIT_BELOW_USAGE",
                    "message": (
                        "The member limit cannot be lower than active members "
                        "and pending invitations."
                    ),
                },
            )
    limits = dict(current_limits)
    if "max_members" in payload.model_fields_set:
        if payload.max_members is None:
            limits.pop("max_members", None)
        else:
            limits["max_members"] = payload.max_members
    settings["limits"] = limits
    settings["embedding_quota"] = {
        "monthly_token_limit": payload.monthly_embedding_token_limit,
        "monthly_budget_micros": payload.monthly_embedding_budget_micros,
    }
    workspace.settings = settings
    now = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=workspace.id,
            actor_id=membership.user_id,
            actor_type=context.principal.principal_type,
            action="workspace.limits.updated",
            resource_type="workspace",
            resource_id=workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace usage limits updated",
            metadata_={},
            created_at=now,
        )
    )
    await session.commit()
    return {
        "data": {
            "max_members": _workspace_member_limit(workspace),
            "monthly_embedding_token_limit": payload.monthly_embedding_token_limit,
            "monthly_embedding_budget_micros": payload.monthly_embedding_budget_micros,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.patch("/{workspace_id}/status")
async def update_workspace_status(
    workspace_id: UUID,
    payload: WorkspaceStatusUpdate,
    request: Request,
    context: WorkspaceContext = Depends(
        require_workspace_permission("workspace.update", allow_suspended=True)
    ),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = _require_workspace_owner_permission(context, "workspace.update")
    workspace = await session.scalar(
        select(Workspace)
        .where(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
        .with_for_update()
    )
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    previous_status = workspace.status
    workspace.status = payload.status
    now = datetime.now(UTC)
    if previous_status != payload.status:
        session.add(
            AuditLog(
                workspace_id=workspace.id,
                actor_id=membership.user_id,
                actor_type=context.principal.principal_type,
                action=f"workspace.{payload.status}",
                resource_type="workspace",
                resource_id=workspace.id,
                outcome="success",
                request_id=getattr(request.state, "correlation_id", "unknown"),
                change_summary=(
                    f"Workspace status changed from {previous_status} to {payload.status}"
                ),
                metadata_={},
                created_at=now,
            )
        )
        session.add(
            OutboxEvent(
                workspace_id=workspace.id,
                event_type=f"workspace.{payload.status}",
                aggregate_type="workspace",
                aggregate_id=workspace.id,
                payload={"previous_status": previous_status, "status": payload.status},
                status="pending",
                attempt_count=0,
                available_at=now,
            )
        )
        await session.commit()
    return {
        "data": WorkspaceResponse.model_validate(workspace).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/{workspace_id}/ownership/transfer")
async def transfer_workspace_ownership(
    workspace_id: UUID,
    payload: WorkspaceOwnershipTransferRequest,
    request: Request,
    context: WorkspaceContext = Depends(
        require_workspace_permission("workspace.transfer_ownership")
    ),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    owner_membership = _require_workspace_owner_permission(
        context,
        "workspace.transfer_ownership",
    )
    membership_id = payload.membership_id
    workspace = await session.scalar(
        select(Workspace)
        .where(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
        .with_for_update()
    )
    if workspace is None or workspace.status != "active":
        raise HTTPException(status_code=409, detail="An active workspace is required")
    memberships = list(
        (
            await session.scalars(
                select(WorkspaceMembership)
                .where(
                    WorkspaceMembership.workspace_id == workspace.id,
                    WorkspaceMembership.id.in_((owner_membership.id, membership_id)),
                )
                .order_by(WorkspaceMembership.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        ).all()
    )
    current_owner = next((row for row in memberships if row.id == owner_membership.id), None)
    target = next((row for row in memberships if row.id == membership_id), None)
    if current_owner is None or target is None:
        raise ResourceNotFound("The requested workspace member was not found.")
    if target.id == current_owner.id:
        raise HTTPException(status_code=422, detail="Choose a different workspace member.")
    if target.status != "active" or target.suspended_at is not None:
        raise HTTPException(
            status_code=409, detail="Ownership can only be transferred to an active member."
        )
    roles = {
        role.key: role
        for role in (
            await session.scalars(
                select(Role).where(
                    Role.workspace_id.is_(None),
                    Role.key.in_(("owner", "administrator")),
                )
            )
        ).all()
    }
    if "owner" not in roles or "administrator" not in roles:
        raise HTTPException(status_code=409, detail="Workspace ownership roles are unavailable.")

    if (
        current_owner.status != "active"
        or current_owner.suspended_at is not None
        or (current_owner.role_id is not None and current_owner.role_id != roles["owner"].id)
        or (current_owner.role_id is None and current_owner.role != "owner")
    ):
        raise HTTPException(
            status_code=409, detail="Workspace ownership changed. Refresh and retry."
        )

    current_owner.role = "administrator"
    current_owner.role_id = roles["administrator"].id
    current_owner.authorization_version += 1
    target.role = "owner"
    target.role_id = roles["owner"].id
    target.authorization_version += 1
    now = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=workspace.id,
            actor_id=current_owner.user_id,
            actor_type=context.principal.principal_type,
            action="workspace.ownership.transferred",
            resource_type="workspace",
            resource_id=workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary="Workspace ownership transferred",
            metadata_={
                "previous_owner_membership_id": str(current_owner.id),
                "new_owner_membership_id": str(target.id),
            },
            created_at=now,
        )
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace.id,
            event_type="workspace.ownership_transferred",
            aggregate_type="workspace",
            aggregate_id=workspace.id,
            payload={"new_owner_membership_id": str(target.id)},
            status="pending",
            attempt_count=0,
            available_at=now,
        )
    )
    await session.commit()
    return {
        "data": {"workspace_id": str(workspace.id), "owner_membership_id": str(target.id)},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.delete("/{workspace_id}")
async def delete_workspace(
    workspace_id: UUID,
    payload: WorkspaceDeleteRequest,
    request: Request,
    context: WorkspaceContext = Depends(
        require_workspace_permission("workspace.delete", allow_suspended=True)
    ),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    membership = _require_workspace_owner_permission(context, "workspace.delete")
    if payload.confirmation != context.workspace.slug:
        raise HTTPException(status_code=422, detail="Workspace slug confirmation does not match.")
    workspace = await session.scalar(
        select(Workspace)
        .where(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
        .with_for_update()
    )
    if workspace is None:
        raise ResourceNotFound("The requested workspace was not found.")
    now = datetime.now(UTC)
    workspace.status = "archived"
    workspace.deleted_at = now
    session.add(
        AuditLog(
            workspace_id=workspace.id,
            actor_id=membership.user_id,
            actor_type=context.principal.principal_type,
            action="workspace.deleted",
            resource_type="workspace",
            resource_id=workspace.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary=("Workspace soft-deleted; data retained for recovery and audit."),
            metadata_={},
            created_at=now,
        )
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace.id,
            event_type="workspace.deleted",
            aggregate_type="workspace",
            aggregate_id=workspace.id,
            payload={"status": "archived"},
            status="pending",
            attempt_count=0,
            available_at=now,
        )
    )
    await session.commit()
    return {
        "data": {"workspace_id": str(workspace.id), "deleted": True, "deleted_at": now.isoformat()},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.patch("/{workspace_id}")
async def update_workspace(
    workspace_id: UUID,
    payload: WorkspaceUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if {"name", "description", "organization_profile", "settings"} & payload.model_fields_set:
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
    if "organization_profile" in updates:
        profile = payload.organization_profile
        if workspace.workspace_type != "organization" or profile is None:
            raise HTTPException(
                status_code=422,
                detail="Only organization workspaces can update a non-empty organization profile.",
            )
        updates["organization_profile"] = profile.model_dump(mode="json")
    changed_profile_fields = [
        field
        for field in ("name", "description", "organization_profile")
        if field in updates and getattr(workspace, field) != updates[field]
    ]
    if "settings" in updates:
        incoming_settings = payload.settings
        if incoming_settings is None:
            raise HTTPException(status_code=422, detail="Workspace settings must be an object.")
        settings = dict(incoming_settings)
        for reserved_key in ("workspace_setup", "limits", "embedding_quota"):
            settings.pop(reserved_key, None)
            existing_value = workspace.settings.get(reserved_key)
            if existing_value is not None:
                settings[reserved_key] = existing_value
        updates["settings"] = settings
    if "settings" in updates and workspace.settings != updates["settings"]:
        changed_profile_fields.append("settings")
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
