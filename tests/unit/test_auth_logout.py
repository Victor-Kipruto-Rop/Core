from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints import auth
from platform_api.core.auth import Principal
from platform_api.identity.deletion import IdentityDeletionError


def principal(principal_type: str = "user") -> Principal:
    return Principal(
        principal_id="user-123",
        principal_type=principal_type,
        subject="user-123",
        issuer="https://identity.example.test/realms/data-platform",
        email="person@example.test",
        name="Person",
    )


async def test_api_logout_revokes_provider_sessions(monkeypatch: pytest.MonkeyPatch) -> None:
    revoke = AsyncMock()
    monkeypatch.setattr(auth, "revoke_upstream_sessions", revoke)

    result = await auth.auth_logout(principal())

    revoke.assert_awaited_once_with(
        "user-123", "https://identity.example.test/realms/data-platform"
    )
    assert result["data"] == {"logged_out": True, "scope": "all_provider_sessions"}


async def test_api_logout_does_not_claim_success_when_provider_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        auth,
        "revoke_upstream_sessions",
        AsyncMock(side_effect=IdentityDeletionError("PROVIDER_UNAVAILABLE")),
    )

    with pytest.raises(HTTPException) as error:
        await auth.auth_logout(principal())

    assert error.value.status_code == 503
    assert error.value.detail["code"] == "SESSION_REVOCATION_UNAVAILABLE"


async def test_api_key_cannot_log_out_a_user(monkeypatch: pytest.MonkeyPatch) -> None:
    revoke = AsyncMock()
    monkeypatch.setattr(auth, "revoke_upstream_sessions", revoke)

    with pytest.raises(HTTPException) as error:
        await auth.auth_logout(principal("service_account"))

    assert error.value.status_code == 403
    revoke.assert_not_awaited()
