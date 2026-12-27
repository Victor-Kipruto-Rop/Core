"""Provider deletion protocol and retry classification."""

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from platform_api.identity import deletion as identity_deletion
from platform_api.models.identity_deletion import IdentityDeletionJob
from pydantic import SecretStr


def job() -> IdentityDeletionJob:
    return IdentityDeletionJob(
        id=uuid4(),
        user_id=uuid4(),
        external_subject="user-1",
        identity_issuer="http://localhost:8080/realms/data-platform",
        status="pending",
        attempt_count=0,
        available_at=datetime.now(UTC),
        completed_at=None,
        last_error_code=None,
    )


@pytest.mark.parametrize("delete_status", [204, 404])
async def test_delete_upstream_identity_accepts_deleted_or_missing_user(
    monkeypatch: pytest.MonkeyPatch, delete_status: int
) -> None:
    settings = SimpleNamespace(
        oidc_issuer="http://localhost:8080/realms/data-platform",
        oidc_server_issuer="http://keycloak:8080/realms/data-platform",
        keycloak_deletion_client_id="core-account-deletion",
        keycloak_deletion_client_secret=SecretStr("test-secret"),
    )
    monkeypatch.setattr(identity_deletion, "get_settings", lambda: settings)
    requests: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.method == "POST":
            return httpx.Response(200, json={"access_token": "test-token"})
        return httpx.Response(delete_status)

    original_client = httpx.AsyncClient

    def client(*, timeout: float, follow_redirects: bool) -> httpx.AsyncClient:
        return original_client(
            timeout=timeout,
            follow_redirects=follow_redirects,
            transport=httpx.MockTransport(respond),
        )

    monkeypatch.setattr(identity_deletion.httpx, "AsyncClient", client)

    await identity_deletion.delete_upstream_identity(job())

    assert requests[0].url == (
        "http://keycloak:8080/realms/data-platform/protocol/openid-connect/token"
    )
    assert requests[1].url == ("http://keycloak:8080/admin/realms/data-platform/users/user-1")
    assert requests[1].headers["authorization"] == "Bearer test-token"


async def test_delete_upstream_identity_classifies_permission_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = SimpleNamespace(
        oidc_issuer="http://localhost:8080/realms/data-platform",
        oidc_server_issuer="http://keycloak:8080/realms/data-platform",
        keycloak_deletion_client_id="core-account-deletion",
        keycloak_deletion_client_secret=SecretStr("test-secret"),
    )
    monkeypatch.setattr(identity_deletion, "get_settings", lambda: settings)

    def respond(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(200, json={"access_token": "test-token"})
        return httpx.Response(403)

    original_client = httpx.AsyncClient

    def client(*, timeout: float, follow_redirects: bool) -> httpx.AsyncClient:
        return original_client(
            timeout=timeout,
            follow_redirects=follow_redirects,
            transport=httpx.MockTransport(respond),
        )

    monkeypatch.setattr(identity_deletion.httpx, "AsyncClient", client)

    with pytest.raises(identity_deletion.IdentityDeletionError) as error:
        await identity_deletion.delete_upstream_identity(job())

    assert error.value.code == "PROVIDER_PERMISSION_DENIED"


async def test_rejects_unexpected_provider_url(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = SimpleNamespace(
        oidc_issuer="http://localhost:8080/realms/data-platform",
        oidc_server_issuer="https://identity.example/other/realm",
        keycloak_deletion_client_id="core-account-deletion",
        keycloak_deletion_client_secret=SecretStr("test-secret"),
    )
    monkeypatch.setattr(identity_deletion, "get_settings", lambda: settings)
    with pytest.raises(identity_deletion.IdentityDeletionError) as error:
        await identity_deletion.delete_upstream_identity(job())
    assert error.value.code == "INVALID_PROVIDER_CONFIGURATION"
