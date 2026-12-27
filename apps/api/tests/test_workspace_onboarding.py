from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from platform_api.api.v1.endpoints.workspaces import (
    complete_workspace_onboarding,
    get_workspace_onboarding_readiness,
    update_workspace,
    update_workspace_onboarding_preferences,
    update_workspace_onboarding_step,
)
from platform_api.schemas.workspaces import (
    WorkspaceOnboardingPreferences,
    WorkspaceOnboardingStepUpdate,
    WorkspaceUpdate,
)


def request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/workspaces/onboarding/complete",
            "headers": [],
            "state": {"correlation_id": "test-correlation"},
        }
    )


def context(
    membership: SimpleNamespace | None,
    *,
    role: str = "viewer",
) -> SimpleNamespace:
    return SimpleNamespace(
        workspace=SimpleNamespace(
            id=uuid4(),
            name="Research",
            slug="research",
            status="active",
            workspace_type="individual",
            organization_profile=None,
            deleted_at=None,
            settings={},
        ),
        membership=membership,
        role=SimpleNamespace(key=role),
        principal=SimpleNamespace(principal_type="user"),
        correlation_id="test-correlation",
    )


@pytest.mark.asyncio
async def test_workspace_onboarding_completion_is_persisted_and_audited() -> None:
    membership = SimpleNamespace(id=uuid4(), user_id=uuid4(), onboarding_completed_at=None)
    workspace_context = context(membership)
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())

    response = await complete_workspace_onboarding(
        workspace_context.workspace.id,
        request(),
        workspace_context,
        session,
    )

    assert isinstance(membership.onboarding_completed_at, datetime)
    audit = session.add.call_args.args[0]
    assert audit.action == "workspace.onboarding.completed"
    assert audit.actor_id == membership.user_id
    assert response["data"]["onboarding_completed"] is True
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_workspace_onboarding_completion_is_idempotent() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        onboarding_completed_at=datetime.now(),
    )
    workspace_context = context(membership)
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())

    await complete_workspace_onboarding(
        workspace_context.workspace.id,
        request(),
        workspace_context,
        session,
    )

    session.add.assert_not_called()
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_workspace_onboarding_requires_user_membership() -> None:
    workspace_context = context(None)
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())

    with pytest.raises(HTTPException) as error:
        await complete_workspace_onboarding(
            workspace_context.workspace.id,
            request(),
            workspace_context,
            session,
        )

    assert error.value.status_code == 403
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_workspace_settings_updates_preserve_the_internal_setup_state(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    existing_setup = {
        "preferences": {"default_sync_mode": "incremental"},
        "preferences_completed": True,
        "team_status": "skipped",
        "source_status": "skipped",
        "source_id": None,
    }
    workspace = SimpleNamespace(
        id=workspace_id,
        name="Research",
        slug="research",
        description=None,
        status="active",
        settings={"workspace_setup": existing_setup, "region": "west"},
        created_at=datetime.now(),
        updated_at=datetime.now(),
    )
    repository = SimpleNamespace(get=AsyncMock(return_value=workspace))
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.workspaces.WorkspaceRepository",
        lambda _session: repository,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=workspace),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    await update_workspace(
        workspace_id,
        WorkspaceUpdate(
            settings={
                "region": "east",
                "workspace_setup": {"team_status": "not_started"},
            }
        ),
        request(),
        SimpleNamespace(
            workspace=workspace,
            membership=SimpleNamespace(user_id=uuid4()),
            principal=SimpleNamespace(principal_type="user"),
            correlation_id="test-correlation",
        ),
        session,
    )

    assert workspace.settings == {
        "region": "east",
        "workspace_setup": existing_setup,
    }
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_workspace_readiness_reports_missing_required_owner_setup_steps() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")

    response = await get_workspace_onboarding_readiness(
        workspace_context.workspace.id,
        workspace_context,
        SimpleNamespace(scalar=AsyncMock(return_value=None)),
    )

    assert response["data"]["ready"] is False
    assert {issue["step"] for issue in response["data"]["blockers"]} == {
        "preferences",
        "team",
        "project",
        "infrastructure",
        "source",
    }


@pytest.mark.asyncio
async def test_workspace_preferences_are_saved_and_audited() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())

    response = await update_workspace_onboarding_preferences(
        workspace_context.workspace.id,
        WorkspaceOnboardingPreferences(default_sync_mode="incremental"),
        request(),
        workspace_context,
        session,
    )

    setup = workspace_context.workspace.settings["workspace_setup"]
    assert setup["preferences"] == {"default_sync_mode": "incremental"}
    assert setup["preferences_completed"] is True
    assert response["data"]["preferences_completed"] is True
    assert session.add.call_args.args[0].action == "workspace.onboarding.preferences.updated"
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_workspace_owner_can_persist_skipped_optional_setup_steps() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")
    session = SimpleNamespace(add=Mock(), commit=AsyncMock(), scalar=AsyncMock())

    await update_workspace_onboarding_step(
        workspace_context.workspace.id,
        WorkspaceOnboardingStepUpdate(step="team", status="skipped"),
        request(),
        workspace_context,
        session,
    )

    setup = workspace_context.workspace.settings["workspace_setup"]
    assert setup["team_status"] == "skipped"
    assert setup["source_status"] == "not_started"
    session.scalar.assert_not_awaited()
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_workspace_owner_cannot_mark_team_invited_without_active_invitation() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")
    session = SimpleNamespace(
        add=Mock(),
        commit=AsyncMock(),
        scalar=AsyncMock(return_value=None),
    )

    with pytest.raises(HTTPException) as error:
        await update_workspace_onboarding_step(
            workspace_context.workspace.id,
            WorkspaceOnboardingStepUpdate(step="team", status="invited"),
            request(),
            workspace_context,
            session,
        )

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "WORKSPACE_INVITATION_REQUIRED"
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_workspace_owner_cannot_mark_an_untested_source_connected() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")
    session = SimpleNamespace(
        add=Mock(),
        commit=AsyncMock(),
        scalar=AsyncMock(
            return_value=SimpleNamespace(
                status="draft",
                last_connection_test_at=None,
            )
        ),
    )

    with pytest.raises(HTTPException) as error:
        await update_workspace_onboarding_step(
            workspace_context.workspace.id,
            WorkspaceOnboardingStepUpdate(
                step="source",
                status="connected",
                source_id=uuid4(),
            ),
            request(),
            workspace_context,
            session,
        )

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "WORKSPACE_SOURCE_NOT_TESTED"
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_workspace_readiness_allows_completed_required_and_skipped_optional_steps() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")
    workspace_context.workspace.settings = {
        "onboarding": {"infrastructure_provider": "minio"},
        "workspace_setup": {
            "preferences": {"default_sync_mode": "full_refresh"},
            "preferences_completed": True,
            "team_status": "skipped",
            "source_status": "skipped",
            "source_id": None,
        },
    }

    response = await get_workspace_onboarding_readiness(
        workspace_context.workspace.id,
        workspace_context,
        SimpleNamespace(scalar=AsyncMock(return_value=uuid4())),
    )

    assert response["data"] == {"ready": True, "blockers": []}


@pytest.mark.asyncio
async def test_workspace_owner_cannot_complete_until_readiness_passes() -> None:
    membership = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        status="active",
        suspended_at=None,
        onboarding_completed_at=None,
    )
    workspace_context = context(membership, role="owner")
    session = SimpleNamespace(
        add=Mock(),
        commit=AsyncMock(),
        scalar=AsyncMock(return_value=None),
    )

    with pytest.raises(HTTPException) as error:
        await complete_workspace_onboarding(
            workspace_context.workspace.id,
            request(),
            workspace_context,
            session,
        )

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "WORKSPACE_NOT_READY"
    assert membership.onboarding_completed_at is None
    session.commit.assert_not_awaited()
