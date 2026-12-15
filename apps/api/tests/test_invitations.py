from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from hashlib import sha256
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import platform_api.email as email_module
import pytest
from fastapi import HTTPException, Request
from platform_api.api.v1.endpoints.memberships import (
    InvitationAccept,
    InvitationCreate,
    InvitationPreview,
    accept_invitation,
    accept_pending_invitation,
    create_invitation,
    list_invitations,
    list_pending_invitations,
    preview_invitation,
    revoke_invitation,
)
from platform_api.core.auth import Principal
from platform_api.email import send_workspace_invitation
from platform_api.models.audit import AuditLog, OutboxEvent

TOKEN = "a" * 43


def invitation(status: str = "pending", expires_at: datetime | None = None):
    return SimpleNamespace(
        id=uuid4(),
        token_hash=sha256(TOKEN.encode("utf-8")).hexdigest(),
        workspace_id=uuid4(),
        role_id=uuid4(),
        invited_by=uuid4(),
        email="member@example.test",
        status=status,
        expires_at=expires_at or datetime.now(UTC) + timedelta(days=1),
        accepted_at=None,
    )


def user():
    return SimpleNamespace(
        id=uuid4(),
        email="member@example.test",
        external_identity_id="identity-1",
        identity_issuer="https://identity.example.test",
        status="active",
        disabled_at=None,
        email_verified=True,
    )


def principal() -> Principal:
    return Principal(
        principal_id="identity-1",
        principal_type="user",
        subject="identity-1",
        issuer="https://identity.example.test",
        email="member@example.test",
        name="Member",
        email_verified=True,
    )


def request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/invitations",
            "headers": [],
            "state": {"correlation_id": "test-correlation"},
        }
    )


async def test_invitation_preview_returns_only_safe_context() -> None:
    invite = invitation()
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=invite),
        get=AsyncMock(
            side_effect=[
                SimpleNamespace(name="Analytics"),
                SimpleNamespace(name="Analyst"),
                SimpleNamespace(display_name="Workspace owner"),
            ]
        ),
    )

    response = await preview_invitation(InvitationPreview(token=TOKEN), session)

    assert response["data"] == {
        "status": "pending",
        "email": "member@example.test",
        "workspace_name": "Analytics",
        "role_name": "Analyst",
        "invited_by": "Workspace owner",
        "expires_at": invite.expires_at.isoformat(),
    }
    assert TOKEN not in str(response)


async def test_pending_invitations_are_scoped_to_verified_identity() -> None:
    invite = invitation()
    workspace = SimpleNamespace(name="Analytics")
    role = SimpleNamespace(name="Analyst")
    inviter = SimpleNamespace(display_name="Workspace owner")
    result = Mock()
    result.all.return_value = [(invite, workspace, role, inviter)]
    member = user()
    member.external_identity_id = "identity-1"
    member.identity_issuer = "https://identity.example.test"
    member.status = "active"
    member.disabled_at = None
    member.email_verified = True
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=member),
        execute=AsyncMock(return_value=result),
    )

    response = await list_pending_invitations(request(), principal(), session)

    assert response["data"] == [
        {
            "id": str(invite.id),
            "workspace_id": str(invite.workspace_id),
            "workspace_name": "Analytics",
            "role_name": "Analyst",
            "invited_by": "Workspace owner",
            "expires_at": invite.expires_at.isoformat(),
        }
    ]
    assert TOKEN not in str(response)
    query = str(session.execute.await_args.args[0])
    assert "workspace_invitations.email" in query
    assert "workspace_invitations.status" in query


async def test_pending_invitations_require_verified_application_user() -> None:
    member = user()
    member.external_identity_id = "identity-1"
    member.identity_issuer = "https://identity.example.test"
    member.status = "active"
    member.disabled_at = None
    member.email_verified = False
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=member),
        execute=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await list_pending_invitations(request(), principal(), session)

    assert error.value.status_code == 403
    session.execute.assert_not_awaited()


async def test_accept_pending_invitation_creates_membership_for_matching_identity() -> None:
    invite = invitation()
    member = user()
    member.external_identity_id = "identity-1"
    member.identity_issuer = "https://identity.example.test"
    member.status = "active"
    member.disabled_at = None
    member.email_verified = True
    workspace = SimpleNamespace(
        id=invite.workspace_id,
        status="active",
        deleted_at=None,
        settings={},
    )
    role = SimpleNamespace(key="analyst", workspace_id=None)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[member, invite, None, workspace, None]),
        get=AsyncMock(return_value=role),
        add=Mock(),
        commit=AsyncMock(),
    )

    response = await accept_pending_invitation(
        invite.id,
        request(),
        principal(),
        session,
    )

    membership = session.add.call_args_list[0].args[0]
    assert membership.workspace_id == invite.workspace_id
    assert membership.user_id == member.id
    assert membership.role == "analyst"
    assert membership.role_id == invite.role_id
    assert membership.onboarding_completed_at is None
    assert invite.status == "accepted"
    assert response["data"]["already_accepted"] is False
    audit = next(
        entry
        for call in session.add.call_args_list
        if isinstance((entry := call.args[0]), AuditLog)
    )
    event = next(
        entry
        for call in session.add.call_args_list
        if isinstance((entry := call.args[0]), OutboxEvent)
    )
    assert audit.action == "invitation.accepted"
    assert audit.resource_id == invite.id
    assert TOKEN not in str(audit.metadata_)
    assert event.event_type == "workspace.member_added"
    session.commit.assert_awaited_once()


async def test_accept_pending_invitation_rejects_mismatched_identity() -> None:
    invite = invitation()
    member = user()
    member.email = "other@example.test"
    member.external_identity_id = "identity-1"
    member.identity_issuer = "https://identity.example.test"
    member.status = "active"
    member.disabled_at = None
    member.email_verified = True
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[member, invite]),
        get=AsyncMock(),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await accept_pending_invitation(invite.id, request(), principal(), session)

    assert error.value.status_code == 403
    session.commit.assert_not_awaited()


async def test_accept_pending_invitation_rejects_expired_invitation() -> None:
    invite = invitation(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    member = user()
    member.external_identity_id = "identity-1"
    member.identity_issuer = "https://identity.example.test"
    member.status = "active"
    member.disabled_at = None
    member.email_verified = True
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[member, invite, None]),
        get=AsyncMock(),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await accept_pending_invitation(invite.id, request(), principal(), session)

    assert error.value.status_code == 404
    session.commit.assert_not_awaited()


async def test_invitation_preview_marks_expired_links() -> None:
    invite = invitation(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=invite),
        get=AsyncMock(
            side_effect=[
                SimpleNamespace(name="Analytics"),
                SimpleNamespace(name="Analyst"),
                SimpleNamespace(display_name="Workspace owner"),
            ]
        ),
    )

    response = await preview_invitation(InvitationPreview(token=TOKEN), session)

    assert response["data"]["status"] == "expired"


async def test_invitation_preview_marks_revoked_links() -> None:
    invite = invitation(status="revoked")
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=invite),
        get=AsyncMock(
            side_effect=[
                SimpleNamespace(name="Analytics"),
                SimpleNamespace(name="Analyst"),
                SimpleNamespace(display_name="Workspace owner"),
            ]
        ),
    )

    response = await preview_invitation(InvitationPreview(token=TOKEN), session)

    assert response["data"]["status"] == "revoked"


async def test_accept_invitation_creates_membership_for_verified_invited_identity() -> None:
    invite = invitation()
    member = user()
    session = SimpleNamespace(
        scalar=AsyncMock(
            side_effect=[
                invite,
                member,
                SimpleNamespace(
                    id=invite.workspace_id, status="active", deleted_at=None, settings={}
                ),
                None,
            ]
        ),
        get=AsyncMock(
            return_value=SimpleNamespace(
                id=invite.role_id,
                key="analyst",
                workspace_id=None,
            )
        ),
        add=Mock(),
        commit=AsyncMock(),
    )

    response = await accept_invitation(
        InvitationAccept(token=TOKEN),
        request(),
        principal(),
        session,
    )

    membership = session.add.call_args_list[0].args[0]
    assert membership.workspace_id == invite.workspace_id
    assert membership.user_id == member.id
    assert membership.role_id == invite.role_id
    assert membership.role == "analyst"
    assert membership.invited_by == invite.invited_by
    assert membership.onboarding_completed_at is None
    assert invite.status == "accepted"
    assert response["data"]["already_accepted"] is False
    audit = next(
        entry
        for call in session.add.call_args_list
        if isinstance((entry := call.args[0]), AuditLog)
    )
    event = next(
        entry
        for call in session.add.call_args_list
        if isinstance((entry := call.args[0]), OutboxEvent)
    )
    assert audit.action == "invitation.accepted"
    assert audit.resource_id == invite.id
    assert TOKEN not in str(audit.metadata_)
    assert event.event_type == "workspace.member_added"
    session.commit.assert_awaited_once()


async def test_accept_invitation_is_idempotent_for_active_member() -> None:
    invite = invitation(status="accepted")
    member = user()
    session = SimpleNamespace(
        scalar=AsyncMock(
            side_effect=[
                invite,
                member,
                SimpleNamespace(status="active", suspended_at=None),
            ]
        ),
        add=Mock(),
        commit=AsyncMock(),
    )

    response = await accept_invitation(
        InvitationAccept(token=TOKEN),
        request(),
        principal(),
        session,
    )

    assert response["data"]["already_accepted"] is True
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_accept_invitation_rejects_a_mismatched_identity() -> None:
    invite = invitation()
    other_user = SimpleNamespace(
        id=uuid4(),
        email="other@example.test",
        email_verified=True,
        status="active",
        disabled_at=None,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[invite, other_user]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await accept_invitation(
            InvitationAccept(token=TOKEN),
            request(),
            principal(),
            session,
        )

    assert error.value.status_code == 403
    session.commit.assert_not_awaited()


async def test_accept_invitation_rejects_an_unverified_identity() -> None:
    invite = invitation()
    unverified_user = SimpleNamespace(
        id=uuid4(),
        email="member@example.test",
        email_verified=False,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[invite, unverified_user]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await accept_invitation(
            InvitationAccept(token=TOKEN),
            request(),
            principal(),
            session,
        )

    assert error.value.status_code == 403
    session.commit.assert_not_awaited()


async def test_accept_invitation_rejects_expired_link() -> None:
    invite = invitation(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[invite, user()]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await accept_invitation(
            InvitationAccept(token=TOKEN),
            request(),
            principal(),
            session,
        )

    assert error.value.status_code == 404
    session.commit.assert_not_awaited()


async def test_list_and_revoke_workspace_invitations() -> None:
    invite = invitation()
    execute_result = Mock()
    execute_result.scalars.return_value = [invite]
    session = SimpleNamespace(
        execute=AsyncMock(return_value=execute_result),
        scalar=AsyncMock(return_value=invite),
        commit=AsyncMock(),
    )
    context = SimpleNamespace(
        workspace=SimpleNamespace(id=invite.workspace_id),
        correlation_id="test-correlation",
    )

    listed = await list_invitations(context, session)
    assert listed["data"][0]["email"] == "member@example.test"

    await revoke_invitation(invite.id, context, session)
    assert invite.status == "revoked"
    assert invite.revoked_at is not None
    session.commit.assert_awaited_once()


@pytest.mark.parametrize(
    ("email_delivered", "expected_delivery"),
    [(True, "sent"), (False, "failed")],
)
async def test_create_first_workspace_invitation_reports_delivery(
    monkeypatch: pytest.MonkeyPatch,
    email_delivered: bool,
    expected_delivery: str,
) -> None:
    role = SimpleNamespace(id=uuid4(), key="analyst", name="Analyst")
    workspace = SimpleNamespace(id=uuid4(), name="Analytics", status="active", settings={})
    membership = SimpleNamespace(user_id=uuid4())
    context = SimpleNamespace(
        workspace=workspace,
        membership=membership,
        correlation_id="test-correlation",
    )
    inviter = SimpleNamespace(display_name="Workspace Owner")
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, role, None]),
        get=AsyncMock(return_value=inviter),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    send_email = AsyncMock(return_value=email_delivered)
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.memberships.send_workspace_invitation",
        send_email,
    )

    response = await create_invitation(
        InvitationCreate(email="member@example.com", role_key="analyst"),
        context,
        session,
    )
    assert response["data"]["email_delivery"] == expected_delivery
    assert response["data"]["email"] == "member@example.com"
    assert "token" not in response["data"]
    send_email.assert_awaited_once()


async def test_administrator_cannot_invite_another_owner(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    role = SimpleNamespace(id=uuid4(), key="owner", name="Owner")
    workspace = SimpleNamespace(id=uuid4(), name="Analytics", status="active", settings={})
    context = SimpleNamespace(
        workspace=workspace,
        membership=SimpleNamespace(user_id=uuid4()),
        role=SimpleNamespace(key="administrator"),
        correlation_id="test-correlation",
    )
    session = SimpleNamespace(scalar=AsyncMock(side_effect=[workspace, role]))
    send_email = AsyncMock(return_value=True)
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.memberships.send_workspace_invitation",
        send_email,
    )

    with pytest.raises(HTTPException) as error:
        await create_invitation(
            InvitationCreate(email="member@example.com", role_key="owner"),
            context,
            session,
        )

    assert error.value.status_code == 403
    assert session.scalar.await_count == 2
    send_email.assert_not_awaited()


async def test_creating_duplicate_invitation_rotates_token_and_sends_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    existing = invitation()
    role = SimpleNamespace(id=uuid4(), key="analyst", name="Analyst")
    workspace = SimpleNamespace(id=uuid4(), name="Analytics", status="active", settings={})
    membership = SimpleNamespace(user_id=uuid4())
    inviter = SimpleNamespace(display_name="Workspace Owner")
    context = SimpleNamespace(
        workspace=workspace,
        membership=membership,
        correlation_id="test-correlation",
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, role, existing]),
        get=AsyncMock(return_value=inviter),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    send_email = AsyncMock(return_value=True)
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.memberships.send_workspace_invitation",
        send_email,
    )

    original_hash = existing.token_hash
    response = await create_invitation(
        InvitationCreate(email="member@example.com", role_key="analyst"),
        context,
        session,
    )

    assert response["data"]["email_delivery"] == "sent"
    assert "token" not in response["data"]
    assert existing.token_hash != original_hash
    send_email.assert_awaited_once()


async def test_invitation_email_contains_acceptance_link(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sent: list[object] = []
    monkeypatch.setattr(email_module, "send_smtp", sent.append)

    delivered = await send_workspace_invitation(
        recipient="member@example.test",
        inviter_name="Workspace Owner",
        workspace_name="Analytics",
        role_name="Analyst",
        raw_token=TOKEN,
        expires_at="2026-12-15T05:00:00+00:00",
    )

    assert delivered is True
    assert len(sent) == 1
    message = sent[0]
    assert isinstance(message, EmailMessage)
    assert message["To"] == "member@example.test"
    payload = message.get_payload()
    if isinstance(payload, list) and payload:
        text_part = payload[0]
        body = text_part.get_payload(decode=True)
        assert isinstance(body, bytes)
        assert "/invitations/accept?token=" in body.decode("utf-8")
    else:
        assert "/invitations/accept?token=" in str(payload)
