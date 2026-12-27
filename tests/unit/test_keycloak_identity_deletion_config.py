import importlib.util
import sys
from pathlib import Path

SCRIPT_PATH = (
    Path(__file__).resolve().parents[2] / "infrastructure/keycloak/configure_identity_deletion.py"
)
sys.path.insert(0, str(SCRIPT_PATH.parent))
SCRIPT_SPEC = importlib.util.spec_from_file_location(
    "configure_identity_deletion",
    SCRIPT_PATH,
)
assert SCRIPT_SPEC is not None and SCRIPT_SPEC.loader is not None
identity_deletion_config = importlib.util.module_from_spec(SCRIPT_SPEC)
SCRIPT_SPEC.loader.exec_module(identity_deletion_config)


def test_configure_dedicated_service_account_and_manage_users_role(
    monkeypatch,
) -> None:
    client = {
        "id": "deletion-client-internal",
        "clientId": "core-delete",
        "enabled": True,
        "protocol": "openid-connect",
        "publicClient": False,
        "serviceAccountsEnabled": False,
        "standardFlowEnabled": True,
        "directAccessGrantsEnabled": True,
        "implicitFlowEnabled": True,
        "authorizationServicesEnabled": False,
        "fullScopeAllowed": True,
    }
    role = {"id": "manage-users-id", "name": "manage-users"}
    calls: list[tuple[str, str, object]] = []
    realm_url = "https://identity.example.test/admin/realms/data-platform"

    def request_json(
        url: str,
        *,
        method: str = "GET",
        payload: object = None,
        access_token: str,
    ) -> object:
        del access_token
        calls.append((url, method, payload))
        if url.endswith("/clients?clientId=core-delete"):
            return [client]
        if url.endswith("/clients/deletion-client-internal"):
            return client
        if url.endswith("/client-secret"):
            return {"type": "secret", "value": "service-secret"}
        if url.endswith("/clients?clientId=realm-management"):
            return [{"id": "realm-management-id", "clientId": "realm-management"}]
        if url.endswith("/roles/manage-users"):
            return role
        if url.endswith("/service-account-user"):
            return {"id": "deletion-service-user"}
        if url.endswith("/role-mappings/clients/realm-management-id"):
            return []
        raise AssertionError(f"Unexpected Keycloak endpoint: {url}")

    monkeypatch.setattr(identity_deletion_config, "request_json", request_json)

    identity_deletion_config.configure(
        "https://identity.example.test",
        "data-platform",
        "admin-token",
        "core-delete",
        "service-secret",
    )

    client_update = next(
        call
        for call in calls
        if call[0] == f"{realm_url}/clients/deletion-client-internal" and call[1] == "PUT"
    )
    update_payload = client_update[2]
    assert isinstance(update_payload, dict)
    assert update_payload["serviceAccountsEnabled"] is True
    assert update_payload["standardFlowEnabled"] is False
    assert update_payload["directAccessGrantsEnabled"] is False
    assert update_payload["implicitFlowEnabled"] is False
    role_assignment = next(call for call in calls if call[1] == "POST")
    assert role_assignment == (
        f"{realm_url}/users/deletion-service-user/role-mappings/clients/realm-management-id",
        "POST",
        [role],
    )
