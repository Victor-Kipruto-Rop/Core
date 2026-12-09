from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from hashlib import sha256
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import platform_api.email as email_module
import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.memberships import (
    InvitationAccept,
    InvitationCreate,
    InvitationPreview,
    accept_invitation,
    create_invitation,
    preview_invitation,
)
from platform_api.core.auth import Principal
from platform_api.email import send_workspace_invitation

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
        scalar=AsyncMock(side_effect=[invite, member, None]),
        add=Mock(),
        commit=AsyncMock(),
    )

    response = await accept_invitation(InvitationAccept(token=TOKEN), principal(), session)

    membership = session.add.call_args.args[0]
    assert membership.workspace_id == invite.workspace_id
    assert membership.user_id == member.id
    assert membership.role_id == invite.role_id
    assert membership.invited_by == invite.invited_by
    assert invite.status == "accepted"
    assert response["data"]["already_accepted"] is False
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

    response = await accept_invitation(InvitationAccept(token=TOKEN), principal(), session)

    assert response["data"]["already_accepted"] is True
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_accept_invitation_rejects_a_mismatched_identity() -> None:
    invite = invitation()
    other_user = SimpleNamespace(
        id=uuid4(),
        email="other@example.test",
        email_verified=True,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[invite, other_user]),
        add=Mock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await accept_invitation(InvitationAccept(token=TOKEN), principal(), session)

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
        await accept_invitation(InvitationAccept(token=TOKEN), principal(), session)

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
        await accept_invitation(InvitationAccept(token=TOKEN), principal(), session)

    assert error.value.status_code == 404
    session.commit.assert_not_awaited()


async def test_creating_duplicate_invitation_rotates_token_and_sends_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    existing = invitation()
    role = SimpleNamespace(id=uuid4(), name="Analyst")
    workspace = SimpleNamespace(id=uuid4(), name="Analytics")
    membership = SimpleNamespace(user_id=uuid4())
    inviter = SimpleNamespace(display_name="Workspace Owner")
    context = SimpleNamespace(
        workspace=workspace,
        membership=membership,
        correlation_id="test-correlation",
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[role, existing]),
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
    monkeypatch.setattr(email_module, "_send_smtp", sent.append)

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
