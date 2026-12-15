from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.memberships import (
    MembershipUpdate,
    remove_member,
    update_member,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext


def make_context(workspace: object, role_key: str = "owner") -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("actor-id", "user", "subject", "issuer", None, None),
        workspace=workspace,
        membership=SimpleNamespace(user_id=uuid4()),
        role=SimpleNamespace(id=uuid4(), key=role_key),
        permissions=frozenset({"members.remove", "members.update"}),
        correlation_id="request-id",
    )


@pytest.mark.asyncio
async def test_cannot_remove_the_last_active_owner() -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    owner_role = SimpleNamespace(id=uuid4(), key="owner")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=owner_role.id,
        role="owner",
        status="active",
        suspended_at=None,
        authorization_version=1,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, owner_role, 0]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await remove_member(membership.id, make_context(workspace), session)

    assert error.value.status_code == 409
    assert membership.status == "active"
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_cannot_demote_the_last_active_owner() -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    owner_role = SimpleNamespace(id=uuid4(), key="owner")
    viewer_role = SimpleNamespace(id=uuid4(), key="viewer")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=owner_role.id,
        role="owner",
        status="active",
        suspended_at=None,
        authorization_version=1,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, owner_role, viewer_role, 0]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await update_member(
            membership.id,
            MembershipUpdate(role_key="viewer"),
            make_context(workspace),
            session,
        )

    assert error.value.status_code == 409
    assert membership.role == "owner"
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_cannot_suspend_the_last_active_owner() -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    owner_role = SimpleNamespace(id=uuid4(), key="owner")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=owner_role.id,
        role="owner",
        status="active",
        suspended_at=None,
        authorization_version=1,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, owner_role, 0]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await update_member(
            membership.id,
            MembershipUpdate(status="suspended"),
            make_context(workspace),
            session,
        )

    assert error.value.status_code == 409
    assert membership.status == "active"
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_member_removal_revokes_authorization_and_is_audited() -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    viewer_role = SimpleNamespace(id=uuid4(), key="viewer")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=viewer_role.id,
        role="viewer",
        status="active",
        suspended_at=None,
        authorization_version=2,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, viewer_role]),
        add=Mock(),
        commit=AsyncMock(),
    )

    await remove_member(membership.id, make_context(workspace), session)

    assert membership.status == "removed"
    assert membership.authorization_version == 3
    added_records = [call.args[0] for call in session.add.call_args_list]
    audit_record = next(record for record in added_records if hasattr(record, "action"))
    outbox_event = next(record for record in added_records if hasattr(record, "event_type"))
    assert audit_record.action == "membership.removed"
    assert outbox_event.event_type == "workspace.member_removed"
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_member_role_update_increments_authorization_version_and_audits() -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    owner_role = SimpleNamespace(id=uuid4(), key="owner")
    analyst_role = SimpleNamespace(id=uuid4(), key="analyst")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=owner_role.id,
        role="owner",
        status="active",
        suspended_at=None,
        authorization_version=3,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, owner_role, analyst_role, 1]),
        add=Mock(),
        commit=AsyncMock(),
    )

    response = await update_member(
        membership.id,
        MembershipUpdate(role_key="analyst"),
        make_context(workspace),
        session,
    )

    assert response["data"]["role_key"] == "analyst"
    assert membership.role_id == analyst_role.id
    assert membership.authorization_version == 4
    audit = session.add.call_args.args[0]
    assert audit.action == "membership.updated"
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_administrator_cannot_promote_member_to_owner() -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    analyst_role = SimpleNamespace(id=uuid4(), key="analyst")
    owner_role = SimpleNamespace(id=uuid4(), key="owner")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=analyst_role.id,
        role="analyst",
        status="active",
        suspended_at=None,
        authorization_version=1,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, analyst_role, owner_role]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await update_member(
            membership.id,
            MembershipUpdate(role_key="owner"),
            make_context(workspace, role_key="administrator"),
            session,
        )

    assert error.value.status_code == 403
    assert membership.role == "analyst"
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("operation", ["suspend", "remove"])
async def test_administrator_cannot_change_an_owner_membership(operation: str) -> None:
    workspace = SimpleNamespace(id=uuid4(), status="active", deleted_at=None)
    owner_role = SimpleNamespace(id=uuid4(), key="owner")
    membership = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace.id,
        role_id=owner_role.id,
        role="owner",
        status="active",
        suspended_at=None,
        authorization_version=1,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, membership, owner_role]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        if operation == "suspend":
            await update_member(
                membership.id,
                MembershipUpdate(status="suspended"),
                make_context(workspace, role_key="administrator"),
                session,
            )
        else:
            await remove_member(
                membership.id,
                make_context(workspace, role_key="administrator"),
                session,
            )

    assert error.value.status_code == 403
    assert membership.status == "active"
    session.commit.assert_not_awaited()
