from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Self
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from platform_api.identity import deletion
from platform_api.identity.deletion import IdentityDeletionError
from pydantic import SecretStr


def test_provider_urls_encode_realm_and_subject() -> None:
    endpoint_url, user_url = deletion._provider_urls(
        "https://identity.example.test/realms/data-platform",
        "subject/with spaces",
    )

    assert endpoint_url == (
        "https://identity.example.test/realms/data-platform/protocol/openid-connect/token"
    )
    assert user_url == (
        "https://identity.example.test/admin/realms/data-platform/users/subject%2Fwith%20spaces"
    )


def test_provider_urls_reject_untrusted_issuer_shapes() -> None:
    with pytest.raises(IdentityDeletionError) as error:
        deletion._provider_urls("https://identity.example.test/other", "subject")

    assert error.value.code == "INVALID_PROVIDER_CONFIGURATION"


@pytest.mark.parametrize("delete_status", [204, 404])
async def test_delete_upstream_identity_accepts_success_or_already_deleted(
    monkeypatch: pytest.MonkeyPatch,
    delete_status: int,
) -> None:
    requests: list[tuple[str, object]] = []

    class FakeAsyncClient:
        def __init__(self, **_kwargs: object) -> None:
            pass

        async def __aenter__(self) -> Self:
            return self

        async def __aexit__(self, *_args: object) -> None:
            return None

        async def post(self, url: str, *, data: dict[str, str]) -> httpx.Response:
            requests.append((url, data))
            return httpx.Response(200, json={"access_token": "temporary-token"})

        async def delete(
            self,
            url: str,
            *,
            headers: dict[str, str],
        ) -> httpx.Response:
            requests.append((url, headers))
            return httpx.Response(delete_status)

    monkeypatch.setattr(
        deletion,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer="https://identity.example.test/realms/data-platform",
            oidc_server_issuer="https://identity.example.test/realms/data-platform",
            keycloak_deletion_client_id="core-delete",
            keycloak_deletion_client_secret=SecretStr("test-secret"),
        ),
    )
    monkeypatch.setattr(deletion.httpx, "AsyncClient", FakeAsyncClient)

    await deletion.delete_upstream_identity(
        SimpleNamespace(
            identity_issuer="https://identity.example.test/realms/data-platform",
            external_subject="user-123",
        )
    )

    assert requests[0][1] == {
        "grant_type": "client_credentials",
        "client_id": "core-delete",
        "client_secret": "test-secret",
    }
    assert requests[1] == (
        "https://identity.example.test/admin/realms/data-platform/users/user-123",
        {"Authorization": "Bearer temporary-token"},
    )


async def test_delete_upstream_identity_rejects_mismatched_identity_issuer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        deletion,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer="https://identity.example.test/realms/data-platform",
            oidc_server_issuer="https://identity.example.test/realms/data-platform",
            keycloak_deletion_client_id="core-delete",
            keycloak_deletion_client_secret=SecretStr("test-secret"),
        ),
    )

    with pytest.raises(IdentityDeletionError) as error:
        await deletion.delete_upstream_identity(
            SimpleNamespace(
                identity_issuer="https://attacker.example.test/realms/other",
                external_subject="user-123",
            )
        )

    assert error.value.code == "IDENTITY_ISSUER_MISMATCH"


@pytest.mark.parametrize("logout_status", [204, 403, 500])
async def test_revoke_upstream_sessions_uses_provider_user_logout(
    monkeypatch: pytest.MonkeyPatch,
    logout_status: int,
) -> None:
    calls: list[tuple[str, object]] = []

    class FakeAsyncClient:
        def __init__(self, **_kwargs: object) -> None:
            pass

        async def __aenter__(self) -> Self:
            return self

        async def __aexit__(self, *_args: object) -> None:
            return None

        async def post(
            self,
            url: str,
            *,
            data: dict[str, str] | None = None,
            headers: dict[str, str] | None = None,
        ) -> httpx.Response:
            calls.append((url, data if data is not None else headers))
            if data is not None:
                return httpx.Response(200, json={"access_token": "temporary-token"})
            return httpx.Response(logout_status)

    issuer = "https://identity.example.test/realms/data-platform"
    monkeypatch.setattr(
        deletion,
        "get_settings",
        lambda: SimpleNamespace(
            oidc_issuer=issuer,
            oidc_server_issuer=issuer,
            keycloak_deletion_client_id="core-delete",
            keycloak_deletion_client_secret=SecretStr("test-secret"),
        ),
    )
    monkeypatch.setattr(deletion.httpx, "AsyncClient", FakeAsyncClient)

    if logout_status == 204:
        await deletion.revoke_upstream_sessions("user-123", issuer)
    else:
        with pytest.raises(IdentityDeletionError) as error:
            await deletion.revoke_upstream_sessions("user-123", issuer)
        assert error.value.code == (
            "PROVIDER_PERMISSION_DENIED" if logout_status == 403 else "PROVIDER_LOGOUT_FAILED"
        )
    assert calls[-1] == (
        "https://identity.example.test/admin/realms/data-platform/users/user-123/logout",
        {"Authorization": "Bearer temporary-token"},
    )


async def test_worker_reschedules_provider_failures(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        deletion, "get_settings", lambda: SimpleNamespace(identity_deletion_enabled=True)
    )
    deletion_job = SimpleNamespace(
        id="test-job",
        status="pending",
        attempt_count=0,
        last_error_code=None,
        available_at=datetime.now(UTC),
    )
    session = AsyncMock()
    session.__aenter__.return_value = session
    session.scalars.return_value = SimpleNamespace(all=lambda: [deletion_job])
    monkeypatch.setattr(deletion, "SessionFactory", lambda: session)
    monkeypatch.setattr(
        deletion,
        "delete_upstream_identity",
        AsyncMock(side_effect=IdentityDeletionError("PROVIDER_UNAVAILABLE")),
    )

    before = datetime.now(UTC)
    result = await deletion.process_due_identity_deletions()

    assert result == {"completed": 0, "retried": 1}
    assert deletion_job.status == "retry"
    assert deletion_job.attempt_count == 1
    assert deletion_job.last_error_code == "PROVIDER_UNAVAILABLE"
    assert deletion_job.available_at > before
    session.commit.assert_awaited_once()


async def test_disabled_worker_does_not_read_or_delete_identity_jobs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        deletion, "get_settings", lambda: SimpleNamespace(identity_deletion_enabled=False)
    )
    factory = Mock()
    monkeypatch.setattr(deletion, "SessionFactory", factory)
    assert await deletion.process_due_identity_deletions() == {"completed": 0, "retried": 0}
    factory.assert_not_called()
