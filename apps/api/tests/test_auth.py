from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.auth import auth_me
from platform_api.core.auth import ROLE_PERMISSIONS, Principal, generate_api_key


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
