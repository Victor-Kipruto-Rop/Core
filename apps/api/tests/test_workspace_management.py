from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from platform_api.api.v1.endpoints.memberships import reject_pending_invitation
from platform_api.api.v1.endpoints.workspaces import (
    delete_workspace,
    transfer_workspace_ownership,
    update_workspace_limits,
    update_workspace_status,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.schemas.workspaces import (
    OrganizationProfile,
    WorkspaceCreate,
    WorkspaceDeleteRequest,
    WorkspaceLimitsUpdate,
    WorkspaceOwnershipTransferRequest,
    WorkspaceStatusUpdate,
)
from pydantic import ValidationError


def make_request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/workspaces",
            "headers": [],
            "state": {"correlation_id": "workspace-management-test"},
        }
    )


def make_context(
    workspace: object,
    membership: object | None = None,
    *,
    role: str = "owner",
    permissions: frozenset[str] | None = None,
) -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("actor", "user", "subject", "issuer", None, None),
        workspace=workspace,
        membership=membership
        or SimpleNamespace(id=uuid4(), user_id=uuid4(), authorization_version=1),
        role=SimpleNamespace(key=role),
        permissions=permissions
        or frozenset(
            {
                "workspace.update",
                "workspace.delete",
                "workspace.transfer_ownership",
            }
        ),
        correlation_id="workspace-management-test",
    )


def test_organization_workspaces_require_a_valid_profile() -> None:
    with pytest.raises(ValidationError):
        WorkspaceCreate(
            name="Acme",
            slug="acme",
            workspace_type="organization",
        )

    workspace = WorkspaceCreate(
        name="Acme",
        slug="acme",
        workspace_type="organization",
        organization_profile=OrganizationProfile(
            organization_name="Acme Inc",
            website="https://example.com",
        ),
    )
    assert workspace.organization_profile is not None
    assert workspace.organization_profile.organization_name == "Acme Inc"


@pytest.mark.asyncio
async def test_workspace_owner_can_suspend_and_reactivate_workspace() -> None:
    workspace = SimpleNamespace(
        id=uuid4(),
        name="Research",
        slug="research",
        description=None,
        status="active",
        workspace_type="individual",
        organization_profile=None,
        settings={},
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
        deleted_at=None,
    )
    membership = SimpleNamespace(user_id=uuid4())
    context = make_context(workspace, membership)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=workspace),
        add=Mock(),
        commit=AsyncMock(),
    )

    suspended = await update_workspace_status(
        workspace.id,
        WorkspaceStatusUpdate(status="suspended"),
        make_request(),
        context,
        session,
    )
    assert suspended["data"]["status"] == "suspended"
    assert workspace.status == "suspended"

    context.workspace.status = "suspended"
    reactivated = await update_workspace_status(
        workspace.id,
        WorkspaceStatusUpdate(status="active"),
        make_request(),
        context,
        session,
    )
    assert reactivated["data"]["status"] == "active"
    assert workspace.status == "active"
    assert session.commit.await_count == 2
    assert [
        call.args[0].action
        for call in session.add.call_args_list
        if hasattr(call.args[0], "action")
    ] == ["workspace.suspended", "workspace.active"]


@pytest.mark.asyncio
async def test_workspace_deletion_requires_slug_and_soft_deletes_for_audit() -> None:
    workspace = SimpleNamespace(id=uuid4(), slug="research", status="active", deleted_at=None)
    context = make_context(workspace)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=workspace),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await delete_workspace(
            workspace.id,
            WorkspaceDeleteRequest(confirmation="wrong"),
            make_request(),
            context,
            session,
        )
    assert error.value.status_code == 422
    session.commit.assert_not_awaited()

    result = await delete_workspace(
        workspace.id,
        WorkspaceDeleteRequest(confirmation="research"),
        make_request(),
        context,
        session,
    )
    assert result["data"]["deleted"] is True
    assert workspace.status == "archived"
    assert isinstance(workspace.deleted_at, datetime)
    session.commit.assert_awaited_once()
    assert any(
        call.args[0].action == "workspace.deleted"
        for call in session.add.call_args_list
        if hasattr(call.args[0], "action")
    )


@pytest.mark.asyncio
async def test_ownership_transfer_promotes_target_and_retains_previous_owner() -> None:
    workspace_id = uuid4()
    current = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        workspace_id=workspace_id,
        role="owner",
        role_id=uuid4(),
        authorization_version=4,
        status="active",
        suspended_at=None,
    )
    target = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        workspace_id=workspace_id,
        role="analyst",
        role_id=uuid4(),
        status="active",
        suspended_at=None,
        authorization_version=2,
    )
    owner_role = SimpleNamespace(key="owner", id=uuid4())
    administrator_role = SimpleNamespace(key="administrator", id=uuid4())
    current.role_id = owner_role.id
    workspace = SimpleNamespace(id=workspace_id, status="active", deleted_at=None)

    def scalars_result(rows: list[object]) -> SimpleNamespace:
        return SimpleNamespace(all=lambda: rows)

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=workspace),
        scalars=AsyncMock(
            side_effect=[
                scalars_result([current, target]),
                scalars_result([owner_role, administrator_role]),
            ]
        ),
        add=Mock(),
        commit=AsyncMock(),
    )
    context = make_context(workspace, current)

    result = await transfer_workspace_ownership(
        workspace_id,
        WorkspaceOwnershipTransferRequest(membership_id=target.id),
        make_request(),
        context,
        session,
    )

    assert result["data"]["owner_membership_id"] == str(target.id)
    assert (current.role, current.role_id, current.authorization_version) == (
        "administrator",
        administrator_role.id,
        5,
    )
    assert (target.role, target.role_id, target.authorization_version) == (
        "owner",
        owner_role.id,
        3,
    )
    session.commit.assert_awaited_once()
    assert any(
        call.args[0].action == "workspace.ownership.transferred"
        for call in session.add.call_args_list
        if hasattr(call.args[0], "action")
    )


@pytest.mark.asyncio
async def test_workspace_limit_cannot_be_lowered_below_active_usage() -> None:
    workspace = SimpleNamespace(
        id=uuid4(),
        settings={"limits": {"max_members": 10}},
    )
    context = make_context(workspace)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, 3, 0]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await update_workspace_limits(
            workspace.id,
            WorkspaceLimitsUpdate(
                max_members=2,
                monthly_embedding_token_limit=100,
                monthly_embedding_budget_micros=1000,
            ),
            make_request(),
            context,
            session,
        )

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "WORKSPACE_MEMBER_LIMIT_BELOW_USAGE"
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_workspace_limit_update_preserves_omitted_member_limit_and_allows_clearing() -> None:
    workspace = SimpleNamespace(
        id=uuid4(),
        settings={
            "limits": {"max_members": 10},
            "embedding_quota": {
                "monthly_token_limit": 100,
                "monthly_budget_micros": 1000,
            },
        },
    )
    context = make_context(workspace)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=workspace),
        add=Mock(),
        commit=AsyncMock(),
    )

    updated = await update_workspace_limits(
        workspace.id,
        WorkspaceLimitsUpdate(
            monthly_embedding_token_limit=200,
            monthly_embedding_budget_micros=2000,
        ),
        make_request(),
        context,
        session,
    )

    assert updated["data"]["max_members"] == 10
    assert workspace.settings["limits"]["max_members"] == 10

    cleared = await update_workspace_limits(
        workspace.id,
        WorkspaceLimitsUpdate(
            max_members=None,
            monthly_embedding_token_limit=300,
            monthly_embedding_budget_micros=3000,
        ),
        make_request(),
        context,
        session,
    )

    assert cleared["data"]["max_members"] is None
    assert "max_members" not in workspace.settings["limits"]
    assert session.commit.await_count == 2


@pytest.mark.asyncio
async def test_verified_invitation_recipient_can_reject_and_audit_invitation() -> None:
    user = SimpleNamespace(
        id=uuid4(),
        email="member@example.com",
        email_verified=True,
        status="active",
        disabled_at=None,
    )
    invitation = SimpleNamespace(
        id=uuid4(),
        workspace_id=uuid4(),
        email="member@example.com",
        status="pending",
        expires_at=datetime.now(UTC) + timedelta(days=1),
        rejected_at=None,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[user, invitation]),
        add=Mock(),
        commit=AsyncMock(),
    )
    principal = Principal(
        "member",
        "user",
        "member-subject",
        "issuer",
        "member@example.com",
        "Member",
        email_verified=True,
    )

    result = await reject_pending_invitation(
        invitation.id,
        make_request(),
        principal,
        session,
    )

    assert result["data"] == {"status": "rejected", "already_rejected": False}
    assert invitation.status == "rejected"
    assert invitation.rejected_at is not None
    session.commit.assert_awaited_once()
    assert session.add.call_args.args[0].action == "invitation.rejected"
