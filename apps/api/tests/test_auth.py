from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.auth import auth_me, provision_identity
from platform_api.api.v1.endpoints.workspaces import create_workspace
from platform_api.core.auth import ROLE_PERMISSIONS, Principal, generate_api_key
from platform_api.schemas.workspaces import WorkspaceCreate


def test_default_roles_are_denied_when_permission_is_missing() -> None:
    assert "pipelines.execute" not in ROLE_PERMISSIONS["viewer"]
    assert "workspace.read" in ROLE_PERMISSIONS["owner"]


def test_api_key_format_and_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("API_KEY_DIGEST_SECRET", "test-api-key-pepper")
    from platform_shared.config import get_settings

    get_settings.cache_clear()
    raw, digest, prefix = generate_api_key("test")
    assert raw.startswith("dp_test_")
    assert len(digest) == 64
    assert prefix.startswith("dp_test_")


async def test_auth_me_returns_forbidden_for_disabled_account() -> None:
    session = SimpleNamespace(
        scalar=AsyncMock(
            return_value=SimpleNamespace(
                disabled_at=datetime.now(UTC),
                status="disabled",
            )
        )
    )
    principal = Principal(
        "identity-1",
        "user",
        "identity-1",
        "https://identity.example.test",
        "member@example.test",
        "Member",
        email_verified=True,
    )

    with pytest.raises(HTTPException) as error:
        await auth_me(principal, session)

    assert error.value.status_code == 403


async def test_auth_me_syncs_verified_provider_email() -> None:
    user = SimpleNamespace(
        id="user-1",
        external_identity_id="identity-1",
        identity_issuer="https://identity.example.test",
        email="old@example.test",
        email_verified=False,
        display_name="Member",
        status="active",
        disabled_at=None,
        last_login_at=None,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[user, None]),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    principal = Principal(
        "identity-1",
        "user",
        "identity-1",
        "https://identity.example.test",
        "Member@Example.Test",
        "Member",
        email_verified=True,
    )

    response = await auth_me(principal, session)

    assert response["data"]["email"] == "member@example.test"
    assert response["data"]["email_verified"] is True
    session.commit.assert_awaited_once()


async def test_unverified_identity_cannot_create_workspace() -> None:
    principal = Principal(
        "identity-1",
        "user",
        "identity-1",
        "https://identity.example.test",
        "member@example.test",
        "Member",
        email_verified=False,
    )

    with pytest.raises(HTTPException) as error:
        await create_workspace(
            WorkspaceCreate(name="Test workspace", slug="test-workspace"),
            SimpleNamespace(state=SimpleNamespace(correlation_id="test")),
            principal,
            SimpleNamespace(),
        )

    assert error.value.status_code == 403
    assert "Email verification is required" in str(error.value.detail)


async def test_provision_identity_returns_authorized_workspace_contexts() -> None:
    role_id = uuid4()
    hidden_role_id = uuid4()
    user = SimpleNamespace(
        id=uuid4(),
        external_identity_id="identity-1",
        identity_issuer="https://identity.example.test",
        email="member@example.test",
        email_verified=True,
        display_name="Member",
        status="active",
        disabled_at=None,
        last_login_at=None,
    )
    workspace = SimpleNamespace(
        id=uuid4(),
        name="Analytics",
        slug="analytics",
        created_at=datetime.now(UTC),
    )
    membership = SimpleNamespace(
        role_id=role_id,
        role="data_engineer",
        onboarding_completed_at=None,
    )
    role = SimpleNamespace(id=role_id, key="data_engineer")
    hidden_workspace = SimpleNamespace(
        id=uuid4(),
        name="Restricted",
        slug="restricted",
        created_at=datetime.now(UTC),
    )
    hidden_membership = SimpleNamespace(
        role_id=hidden_role_id,
        role="custom_limited",
        onboarding_completed_at=None,
    )
    hidden_role = SimpleNamespace(id=hidden_role_id, key="custom_limited")
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=user),
        commit=AsyncMock(),
        refresh=AsyncMock(),
        execute=AsyncMock(
            side_effect=[
                SimpleNamespace(
                    all=Mock(
                        return_value=[
                            (workspace, membership, role),
                            (hidden_workspace, hidden_membership, hidden_role),
                        ]
                    )
                ),
                SimpleNamespace(
                    all=Mock(
                        return_value=[
                            (role_id, "workspace.read"),
                            (role_id, "pipelines.read"),
                            (hidden_role_id, "pipelines.read"),
                        ]
                    )
                ),
            ]
        ),
    )
    principal = Principal(
        "identity-1",
        "user",
        "identity-1",
        "https://identity.example.test",
        "member@example.test",
        "Member",
        email_verified=True,
    )
    request = SimpleNamespace(state=SimpleNamespace(correlation_id="request-1"))

    response = await provision_identity(request, principal, session)

    assert response["data"] == {
        "user": {
            "id": str(user.id),
            "external_identity_id": "identity-1",
            "email": "member@example.test",
            "email_verified": True,
            "display_name": "Member",
            "status": "active",
        },
        "workspaces": [
            {
                "workspace_id": str(workspace.id),
                "name": "Analytics",
                "slug": "analytics",
                "role": "data_engineer",
                "permissions": ["pipelines.read", "workspace.read"],
                "onboarding_completed": False,
            }
        ],
    }


async def test_provision_identity_rejects_non_user_principals() -> None:
    principal = Principal(
        "api-key-1",
        "api_key",
        "api-key-1",
        None,
        None,
        None,
    )

    with pytest.raises(HTTPException) as error:
        await provision_identity(
            SimpleNamespace(state=SimpleNamespace(correlation_id="request-1")),
            principal,
            SimpleNamespace(),
        )

    assert error.value.status_code == 403
