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
    payload: dict[str, object] | list[dict[str, object]] | None = None,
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


def configure_smtp(
    base_url: str,
    realm: str,
    access_token: str,
    *,
    host: str,
    port: str,
    sender: str,
    display_name: str,
    username: str | None,
    password: str | None,
    use_tls: bool,
) -> str:
    if not host.strip() or not sender.strip():
        raise ValueError("SMTP host and sender address are required.")
    try:
        port_number = int(port)
    except ValueError as error:
        raise ValueError("SMTP port must be an integer.") from error
    if not 1 <= port_number <= 65535:
        raise ValueError("SMTP port must be between 1 and 65535.")
    if bool(username) != bool(password):
        raise ValueError("SMTP_USERNAME and SMTP_PASSWORD must be set together.")

    smtp_server = {
        "host": host.strip(),
        "port": str(port_number),
        "from": sender.strip(),
        "fromDisplayName": display_name.strip(),
        "ssl": "false",
        "starttls": str(use_tls).lower(),
        "auth": str(bool(username)).lower(),
    }
    if username and password:
        smtp_server["user"] = username
        smtp_server["password"] = password

    realm_path = quote(realm, safe="")
    realm_url = f"{base_url}/admin/realms/{realm_path}"
    representation = request_json(realm_url, access_token=access_token)
    if not isinstance(representation, dict):
        raise RuntimeError("Keycloak returned an invalid realm representation")
    if representation.get("smtpServer") == smtp_server:
        return "unchanged"

    representation["smtpServer"] = smtp_server
    request_json(
        realm_url,
        method="PUT",
        payload=representation,
        access_token=access_token,
    )
    return "updated"


def normalize_dashboard_origin(value: str) -> str:
    parsed = urlsplit(value)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Dashboard URLs must be HTTP(S) origins without a path.")
    try:
        port = parsed.port
    except ValueError as error:
        raise ValueError("Dashboard URL contains an invalid port.") from error
    if port == 0:
        raise ValueError("Dashboard URL contains an invalid port.")
    if parsed.scheme != "https" and parsed.hostname.lower().rstrip(".") not in {
        "localhost",
        "127.0.0.1",
        "::1",
    }:
        raise ValueError("Non-local dashboard origins must use HTTPS.")
    hostname = parsed.hostname.lower().rstrip(".")
    formatted_host = f"[{hostname}]" if ":" in hostname else hostname
    port_suffix = f":{port}" if port is not None else ""
    return f"{parsed.scheme}://{formatted_host}{port_suffix}"


def configure_dashboard_client(
    base_url: str,
    realm: str,
    access_token: str,
    origins: list[str],
) -> str:
    if not origins:
        raise ValueError("At least one dashboard origin is required.")
    normalized_origins = list(dict.fromkeys(normalize_dashboard_origin(item) for item in origins))
    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    clients = request_json(
        f"{realm_url}/clients?clientId={quote('data-platform-dashboard', safe='')}",
        access_token=access_token,
    )
    if not isinstance(clients, list):
        raise RuntimeError("Keycloak returned an invalid dashboard client list")
    client = next(
        (
            item
            for item in clients
            if isinstance(item, dict) and item.get("clientId") == "data-platform-dashboard"
        ),
        None,
    )
    if client is None:
        raise RuntimeError("The dashboard Keycloak client is unavailable")
    client_id = client.get("id")
    if not isinstance(client_id, str):
        raise RuntimeError("The dashboard Keycloak client has no identifier")

    redirect_uris = client.get("redirectUris", [])
    web_origins = client.get("webOrigins", [])
    if not isinstance(redirect_uris, list) or not all(
        isinstance(item, str) for item in redirect_uris
    ):
        raise RuntimeError("Keycloak returned invalid dashboard redirect URIs")
    if not isinstance(web_origins, list) or not all(isinstance(item, str) for item in web_origins):
        raise RuntimeError("Keycloak returned invalid dashboard web origins")

    updated = dict(client)
    updated["redirectUris"] = list(
        dict.fromkeys(
            [
                *redirect_uris,
                *(f"{origin}/api/auth/callback" for origin in normalized_origins),
            ]
        )
    )
    updated["webOrigins"] = list(dict.fromkeys([*web_origins, *normalized_origins]))
    attributes = updated.get("attributes")
    if not isinstance(attributes, dict):
        attributes = {}
    else:
        attributes = dict(attributes)
    logout_uris = attributes.get("post.logout.redirect.uris", "")
    if not isinstance(logout_uris, str):
        raise RuntimeError("Keycloak returned invalid dashboard logout redirect URIs")
    attributes["post.logout.redirect.uris"] = "##".join(
        dict.fromkeys(
            [
                *(item for item in logout_uris.split("##") if item),
                *(f"{origin}/*" for origin in normalized_origins),
            ]
        )
    )
    updated["attributes"] = attributes
    updated["baseUrl"] = normalized_origins[0]

    if updated == client:
        return "unchanged"
    request_json(
        f"{realm_url}/clients/{quote(client_id, safe='')}",
        method="PUT",
        payload=updated,
        access_token=access_token,
    )
    return "updated"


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
    parser.add_argument(
        "--configure-smtp",
        action="store_true",
        help="Apply SMTP settings from the environment to the Keycloak realm",
    )
    parser.add_argument(
        "--configure-dashboard-client",
        action="store_true",
        help="Apply dashboard callback and web origins from the environment",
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

    if not configured and not args.configure_smtp and not args.configure_dashboard_client:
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

    dashboard_origins: list[str] = []
    if args.configure_dashboard_client:
        dashboard_origins = [
            os.environ.get("DASHBOARD_PUBLIC_URL", "").strip(),
            os.environ.get("NEXT_PUBLIC_APP_URL", "").strip(),
        ]
        dashboard_origins = [origin for origin in dashboard_origins if origin]
        if not dashboard_origins:
            raise SystemExit(
                "Set DASHBOARD_PUBLIC_URL or NEXT_PUBLIC_APP_URL to configure "
                "the dashboard Keycloak client."
            )
        for origin in dashboard_origins:
            normalize_dashboard_origin(origin)

    access_token = get_admin_token(base_url, username, password)
    if args.configure_dashboard_client:
        result = configure_dashboard_client(
            base_url,
            realm,
            access_token,
            dashboard_origins,
        )
        print(f"Keycloak dashboard client callback settings {result}.")

    if args.configure_smtp:
        smtp_host = os.environ.get("SMTP_HOST_DOCKER", os.environ.get("SMTP_HOST", "mailpit"))
        smtp_username = os.environ.get("SMTP_USERNAME", "").strip()
        smtp_password = os.environ.get("SMTP_PASSWORD", "")
        tls_value = os.environ.get("SMTP_USE_TLS", "false").strip().lower()
        if tls_value not in {"true", "false"}:
            raise SystemExit("SMTP_USE_TLS must be either true or false.")
        result = configure_smtp(
            base_url,
            realm,
            access_token,
            host=smtp_host,
            port=os.environ.get("SMTP_PORT", "1025"),
            sender=os.environ.get("SMTP_FROM", "no-reply@data-platform.local"),
            display_name=os.environ.get("SMTP_FROM_DISPLAY_NAME", "Core"),
            username=smtp_username or None,
            password=smtp_password or None,
            use_tls=tls_value == "true",
        )
        print(f"Keycloak realm SMTP settings {result}.")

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
