#!/usr/bin/env python3
"""Configure the dedicated service client for Core account deletion."""

import argparse
import os
from pathlib import Path
from urllib.parse import quote

from configure_identity_providers import (
    DEFAULT_ENV_FILE,
    get_admin_token,
    load_env_file,
    request_json,
)
from configure_password_recovery import json_object, objects


def configure(base_url: str, realm: str, token: str, client_id: str, secret: str) -> None:
    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    clients = objects(
        request_json(
            f"{realm_url}/clients?clientId={quote(client_id, safe='')}",
            access_token=token,
        ),
        "clients",
    )
    client = next((item for item in clients if item.get("clientId") == client_id), None)
    desired: dict[str, object] = {
        "clientId": client_id,
        "enabled": True,
        "protocol": "openid-connect",
        "publicClient": False,
        "serviceAccountsEnabled": True,
        "standardFlowEnabled": False,
        "directAccessGrantsEnabled": False,
        "implicitFlowEnabled": False,
        "authorizationServicesEnabled": False,
        "secret": secret,
        "fullScopeAllowed": True,
    }
    if client is None:
        request_json(f"{realm_url}/clients", method="POST", payload=desired, access_token=token)
        clients = objects(
            request_json(
                f"{realm_url}/clients?clientId={quote(client_id, safe='')}",
                access_token=token,
            ),
            "clients",
        )
        client = next((item for item in clients if item.get("clientId") == client_id), None)
    if client is None:
        raise RuntimeError("Keycloak did not create the identity deletion client")
    internal_id = client.get("id")
    if not isinstance(internal_id, str):
        raise RuntimeError("Keycloak deletion client has no identifier")
    client_url = f"{realm_url}/clients/{quote(internal_id, safe='')}"
    client = json_object(request_json(client_url, access_token=token), "deletion client")
    if any(client.get(key) != value for key, value in desired.items() if key != "secret"):
        request_json(client_url, method="PUT", payload={**client, **desired}, access_token=token)
    credentials = json_object(
        request_json(f"{client_url}/client-secret", access_token=token), "client secret"
    )
    if credentials.get("value") != secret:
        request_json(
            f"{client_url}/client-secret",
            method="PUT",
            payload={"type": "secret", "value": secret},
            access_token=token,
        )

    management_clients = objects(
        request_json(f"{realm_url}/clients?clientId=realm-management", access_token=token),
        "realm management clients",
    )
    management = next(
        (item for item in management_clients if item.get("clientId") == "realm-management"),
        None,
    )
    management_id_value = management.get("id") if management is not None else None
    if not isinstance(management_id_value, str):
        raise RuntimeError("Keycloak realm-management client is unavailable")
    management_id = management_id_value
    role = json_object(
        request_json(
            f"{realm_url}/clients/{quote(management_id, safe='')}/roles/manage-users",
            access_token=token,
        ),
        "manage-users role",
    )
    service_user = json_object(
        request_json(f"{client_url}/service-account-user", access_token=token),
        "service account",
    )
    service_user_id = service_user.get("id")
    if not isinstance(service_user_id, str):
        raise RuntimeError("Keycloak deletion service account has no identifier")
    roles_url = (
        f"{realm_url}/users/{quote(service_user_id, safe='')}/role-mappings/clients/"
        f"{quote(management_id, safe='')}"
    )
    existing = objects(request_json(roles_url, access_token=token), "service roles")
    if not any(item.get("name") == "manage-users" for item in existing):
        request_json(roles_url, method="POST", payload=[role], access_token=token)
    print("Keycloak identity deletion service client configured.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=DEFAULT_ENV_FILE)
    args = parser.parse_args()
    load_env_file(args.env_file)
    username = os.environ.get("KEYCLOAK_ADMIN_USERNAME", "")
    password = os.environ.get("KEYCLOAK_ADMIN_PASSWORD", "")
    client_id = os.environ.get("KEYCLOAK_DELETION_CLIENT_ID", "")
    secret = os.environ.get("KEYCLOAK_DELETION_CLIENT_SECRET", "")
    if not all((username, password, client_id, secret)):
        raise SystemExit("Set Keycloak admin and deletion-client credentials in the environment")
    base_url = os.environ.get("KEYCLOAK_BASE_URL", "http://localhost:8080").rstrip("/")
    realm = os.environ.get("KEYCLOAK_REALM", "data-platform")
    configure(base_url, realm, get_admin_token(base_url, username, password), client_id, secret)


if __name__ == "__main__":
    main()
