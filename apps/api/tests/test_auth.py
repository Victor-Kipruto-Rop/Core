from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints import auth as auth_endpoint
from platform_api.api.v1.endpoints.auth import (
    DeleteAccountRequest,
    auth_me,
    delete_account,
    provision_identity,
)
from platform_api.api.v1.endpoints.workspaces import create_workspace
from platform_api.core.auth import ROLE_PERMISSIONS, Principal, generate_api_key
from platform_api.models.identity_deletion import IdentityDeletionJob
from platform_api.schemas.workspaces import WorkspaceCreate
from pydantic import SecretStr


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


async def test_delete_account_anonymizes_profile_and_queues_identity_removal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        auth_endpoint,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer="https://identity.example.test",
            oidc_server_issuer="https://identity.example.test",
            identity_deletion_enabled=True,
            keycloak_deletion_client_id="core-delete",
            keycloak_deletion_client_secret=SecretStr("test-secret"),
        ),
    )
    user = SimpleNamespace(
        id=uuid4(),
        external_identity_id="identity-1",
        identity_issuer="https://identity.example.test",
        email="member@example.test",
        email_verified=True,
        display_name="Member",
        status="active",
        disabled_at=None,
        last_login_at=datetime.now(UTC),
        profile_metadata={"phone": "+15555550123"},
    )
    membership = SimpleNamespace(
        workspace_id=uuid4(),
        status="active",
        suspended_at=None,
        authorization_version=3,
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[user, None, None]),
        scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[membership]))),
        add=Mock(),
        commit=AsyncMock(),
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

    result = await delete_account(
        DeleteAccountRequest(confirmation="DELETE"),
        SimpleNamespace(state=SimpleNamespace(correlation_id="request-1")),
        principal,
        session,
    )

    assert user.status == "deleted"
    assert user.disabled_at is not None
    assert user.email == f"deleted+{user.id}@users.invalid"
    assert user.email_verified is False
    assert user.display_name == "Deleted account"
    assert user.profile_metadata == {}
    assert membership.status == "removed"
    assert membership.suspended_at is not None
    assert membership.authorization_version == 4
    assert result["data"] == {"deletion_status": "pending"}
    assert session.add.call_count == 2
    assert session.add.call_args_list[0].args[0].action == "account.deletion_requested"
    job = session.add.call_args_list[1].args[0]
    assert isinstance(job, IdentityDeletionJob)
    assert job.external_subject == "identity-1"
    assert job.status == "pending"
    session.commit.assert_awaited_once()


async def test_delete_account_requires_workspace_ownership_transfer() -> None:
    user = SimpleNamespace(id=uuid4(), status="active", disabled_at=None)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[user, uuid4()]),
        scalars=AsyncMock(),
        commit=AsyncMock(),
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
        await delete_account(
            DeleteAccountRequest(confirmation="DELETE"),
            SimpleNamespace(state=SimpleNamespace(correlation_id="request-1")),
            principal,
            session,
        )

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "ACCOUNT_OWNS_WORKSPACE"
    session.scalars.assert_not_awaited()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("enabled,configured", [(True, False), (False, True)])
async def test_delete_account_requires_identity_deletion_client(
    monkeypatch: pytest.MonkeyPatch,
    enabled: bool,
    configured: bool,
) -> None:
    monkeypatch.setattr(
        auth_endpoint,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer="https://identity.example.test",
            oidc_server_issuer="https://identity.example.test",
            identity_deletion_enabled=enabled,
            keycloak_deletion_client_id="core-delete" if configured else None,
            keycloak_deletion_client_secret=SecretStr("test-secret") if configured else None,
        ),
    )
    session = SimpleNamespace(
        scalar=AsyncMock(
            side_effect=[SimpleNamespace(id=uuid4(), status="active", disabled_at=None), None]
        ),
        scalars=AsyncMock(),
        add=Mock(),
        commit=AsyncMock(),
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
        await delete_account(
            DeleteAccountRequest(confirmation="DELETE"),
            SimpleNamespace(state=SimpleNamespace(correlation_id="request-1")),
            principal,
            session,
        )

    assert error.value.status_code == 503
    assert error.value.detail["code"] == "IDENTITY_DELETION_UNAVAILABLE"
    session.scalars.assert_not_awaited()
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_delete_account_rechecks_ownership_after_membership_locks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        auth_endpoint,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer="https://identity.example.test",
            oidc_server_issuer="https://identity.example.test",
            identity_deletion_enabled=True,
            keycloak_deletion_client_id="core-delete",
            keycloak_deletion_client_secret=SecretStr("test-secret"),
        ),
    )
    user = SimpleNamespace(id=uuid4(), status="active", disabled_at=None)
    membership = SimpleNamespace(id=uuid4(), status="active")
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[user, None, membership.id]),
        scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[membership]))),
        add=Mock(),
        commit=AsyncMock(),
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
        await delete_account(
            DeleteAccountRequest(confirmation="DELETE"),
            SimpleNamespace(state=SimpleNamespace(correlation_id="request-race")),
            principal,
            session,
        )
    assert error.value.status_code == 409
    assert error.value.detail["code"] == "ACCOUNT_OWNS_WORKSPACE"
    assert user.status == "active"
    assert membership.status == "active"
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_deleted_application_account_cannot_use_protected_api(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from platform_api import core

    class FakeValidator:
        def __init__(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def validate(self, _token: str) -> SimpleNamespace:
            return SimpleNamespace(
                subject="identity-1",
                issuer="https://identity.example.test",
                issued_at=1700000000,
                email="member@example.test",
                name="Member",
                email_verified=True,
            )

    monkeypatch.setattr(
        core.auth,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer="https://identity.example.test",
            oidc_audience="data-platform-api",
            oidc_clock_skew_seconds=30,
            oidc_access_token_max_lifetime_seconds=300,
            oidc_jwks_cache_ttl=300,
            oidc_server_issuer=None,
            app_env="production",
            app_debug=False,
        ),
    )
    monkeypatch.setattr(core.auth, "TokenValidator", FakeValidator)
    monkeypatch.setattr(core.auth, "reject_revoked_token", AsyncMock())
    session = SimpleNamespace(
        scalar=AsyncMock(
            return_value=SimpleNamespace(
                status="deleted",
                disabled_at=datetime.now(UTC),
            )
        )
    )

    with pytest.raises(HTTPException) as error:
        await core.auth.get_principal(SimpleNamespace(), "Bearer valid-token", None, session)

    assert error.value.status_code == 403
