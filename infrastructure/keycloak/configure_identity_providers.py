#!/usr/bin/env python3
"""Provision optional Google and GitHub identity providers in Keycloak."""

import argparse
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_ENV_FILE = ROOT / ".env"

PROVIDERS = (
    {
        "alias": "google",
        "displayName": "Google",
        "providerId": "google",
        "client_id_env": "GOOGLE_OAUTH_CLIENT_ID",
        "client_secret_env": "GOOGLE_OAUTH_CLIENT_SECRET",
        "defaultScope": "openid email profile",
    },
    {
        "alias": "github",
        "displayName": "GitHub",
        "providerId": "github",
        "client_id_env": "GITHUB_OAUTH_CLIENT_ID",
        "client_secret_env": "GITHUB_OAUTH_CLIENT_SECRET",
        "defaultScope": "read:user user:email",
    },
)


def load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


def request_json(
    url: str,
    *,
    method: str = "GET",
    payload: dict[str, object] | None = None,
    form: dict[str, str] | None = None,
    access_token: str | None = None,
) -> object:
    parsed_url = urlsplit(url)
    if (
        parsed_url.scheme not in {"http", "https"}
        or not parsed_url.netloc
        or parsed_url.username
        or parsed_url.password
    ):
        raise ValueError("Keycloak Admin API URLs must use HTTP or HTTPS.")

    headers: dict[str, str] = {"Accept": "application/json"}
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    elif form is not None:
        body = urlencode(form).encode("utf-8")
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    else:
        body = None

    request = Request(url, data=body, headers=headers, method=method)  # noqa: S310
    try:
        with urlopen(request, timeout=15) as response:  # noqa: S310
            response_body = response.read()
    except HTTPError as error:
        raise RuntimeError(
            f"Keycloak Admin API returned HTTP {error.code} for {method} {url}"
        ) from error
    return json.loads(response_body) if response_body else None


def get_admin_token(base_url: str, username: str, password: str) -> str:
    token_response = request_json(
        f"{base_url}/realms/master/protocol/openid-connect/token",
        method="POST",
        form={
            "grant_type": "password",
            "client_id": "admin-cli",
            "username": username,
            "password": password,
        },
    )
    if not isinstance(token_response, dict) or not token_response.get("access_token"):
        raise RuntimeError("Keycloak did not return an admin access token")
    return str(token_response["access_token"])


def configure_provider(
    base_url: str,
    realm: str,
    access_token: str,
    provider: dict[str, str],
    client_id: str,
    client_secret: str,
) -> str:
    realm_path = quote(realm, safe="")
    collection_url = f"{base_url}/admin/realms/{realm_path}/identity-provider/instances"
    instances = request_json(collection_url, access_token=access_token)
    if not isinstance(instances, list):
        raise RuntimeError("Keycloak returned an invalid identity-provider list")

    provider_config = {
        "clientId": client_id,
        "clientSecret": client_secret,
        "defaultScope": provider["defaultScope"],
    }
    representation: dict[str, object] = {
        "alias": provider["alias"],
        "displayName": provider["displayName"],
        "providerId": provider["providerId"],
        "enabled": True,
        "trustEmail": False,
        "storeToken": False,
        "addReadTokenRoleOnCreate": False,
        "linkOnly": False,
        "config": provider_config,
    }

    existing = next(
        (
            instance
            for instance in instances
            if isinstance(instance, dict) and instance.get("alias") == provider["alias"]
        ),
        None,
    )
    if existing is None:
        request_json(
            collection_url,
            method="POST",
            payload=representation,
            access_token=access_token,
        )
        return "created"

    if existing.get("providerId") != provider["providerId"]:
        raise RuntimeError(
            f"Identity-provider alias {provider['alias']} is used by another provider"
        )
    representation.update(existing)
    representation["enabled"] = True
    current_config = existing.get("config")
    representation["config"] = {
        **(current_config if isinstance(current_config, dict) else {}),
        **provider_config,
    }
    instance_path = quote(provider["alias"], safe="")
    request_json(
        f"{collection_url}/{instance_path}",
        method="PUT",
        payload=representation,
        access_token=access_token,
    )
    return "updated"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--env-file",
        type=Path,
        default=DEFAULT_ENV_FILE,
        help="Environment file to load (defaults to the repository .env)",
    )
    args = parser.parse_args()
    load_env_file(args.env_file)

    configured: list[tuple[dict[str, str], str, str]] = []
    for provider in PROVIDERS:
        client_id = os.environ.get(provider["client_id_env"], "").strip()
        client_secret = os.environ.get(provider["client_secret_env"], "")
        if bool(client_id) != bool(client_secret):
            raise SystemExit(
                f"Set both {provider['client_id_env']} and "
                f"{provider['client_secret_env']} to enable {provider['displayName']}."
            )
        if client_id and client_secret:
            configured.append((provider, client_id, client_secret))

    if not configured:
        print("No Google or GitHub credentials are set; Keycloak was not changed.")
        return

    base_url = os.environ.get("KEYCLOAK_BASE_URL", "http://localhost:8080").rstrip("/")
    parsed_base_url = urlsplit(base_url)
    if (
        parsed_base_url.scheme not in {"http", "https"}
        or not parsed_base_url.netloc
        or parsed_base_url.username
        or parsed_base_url.password
        or parsed_base_url.query
        or parsed_base_url.fragment
    ):
        raise SystemExit(
            "KEYCLOAK_BASE_URL must be an HTTP or HTTPS URL without credentials, "
            "query, or fragment."
        )
    realm = os.environ.get("KEYCLOAK_REALM", "data-platform")
    username = os.environ.get("KEYCLOAK_ADMIN_USERNAME", "")
    password = os.environ.get("KEYCLOAK_ADMIN_PASSWORD", "")
    if not username or not password:
        raise SystemExit(
            "Set KEYCLOAK_ADMIN_USERNAME and KEYCLOAK_ADMIN_PASSWORD in the "
            "environment or .env file."
        )

    access_token = get_admin_token(base_url, username, password)
    for provider, client_id, client_secret in configured:
        result = configure_provider(
            base_url,
            realm,
            access_token,
            provider,
            client_id,
            client_secret,
        )
        print(f"{provider['displayName']} identity provider {result}.")


if __name__ == "__main__":
    main()
