"""Render review-only identity and public URL inputs for a private Core staging VM."""

import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
REALM_PATH = ROOT / "infrastructure/keycloak/data-platform-realm.json"
LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


def private_origin(value: str) -> str:
    """Accept only canonical HTTPS origins in the reserved .test DNS namespace."""
    try:
        parsed = urlsplit(value)
        host = parsed.hostname or ""
    except ValueError:
        raise argparse.ArgumentTypeError("Expected an HTTPS .test origin") from None
    if (
        not host.endswith(".test")
        or len(host) > 253
        or not all(LABEL.fullmatch(label) for label in host.split("."))
        or value != f"https://{host}"
    ):
        raise argparse.ArgumentTypeError(
            "Use a canonical https://NAME.test origin without port, path, query or credentials"
        )
    return value


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dashboard", required=True, type=private_origin)
    parser.add_argument("--api", required=True, type=private_origin)
    parser.add_argument("--identity", required=True, type=private_origin)
    parser.add_argument("--artifact", choices=("realm", "environment"), required=True)
    args = parser.parse_args()
    dashboard, api, identity = args.dashboard, args.api, args.identity
    if len({dashboard, api, identity}) != 3:
        parser.error("Dashboard, API and identity must have distinct private staging origins")

    # Leave the checked-in local development realm unchanged.
    realm = json.loads(REALM_PATH.read_text())
    if (
        realm.get("realm") != "data-platform"
        or realm.get("users")
        or realm.get("identityProviders")
    ):
        parser.error("Unexpected base realm, users or external providers; review before rendering")
    clients = [
        client for client in realm["clients"] if client.get("clientId") == "data-platform-dashboard"
    ]
    if len(clients) != 1:
        parser.error("Expected exactly one dashboard client")
    client = clients[0]
    client.update(
        baseUrl=dashboard,
        redirectUris=[f"{dashboard}/api/auth/callback"],
        webOrigins=[dashboard],
        directAccessGrantsEnabled=False,
        implicitFlowEnabled=False,
    )
    client["attributes"].update(
        {
            "pkce.code.challenge.method": "S256",
            "post.logout.redirect.uris": f"{dashboard}##{dashboard}/",
        }
    )
    realm["sslRequired"] = "all"
    # Mailpit is a private synthetic mailbox, not an internet SMTP relay.
    realm["smtpServer"] = {
        "host": "mailpit",
        "port": "1025",
        "from": "no-reply@core.test",
        "fromDisplayName": "Core staging",
        "ssl": "false",
        "starttls": "false",
        "auth": "false",
    }

    issuer = f"{identity}/realms/{realm['realm']}"
    environment = {
        "APP_ENV": "staging",
        "APP_DEBUG": "false",
        "NEXT_PUBLIC_APP_ENV": "staging",
        "API_BASE_URL": api,
        "NEXT_PUBLIC_API_BASE_URL": api,
        "API_CORS_ORIGINS": dashboard,
        "DASHBOARD_PUBLIC_URL": dashboard,
        "NEXT_PUBLIC_APP_URL": dashboard,
        "OIDC_ISSUER": issuer,
        # The Next.js auth server rejects private HTTP issuers outside dev/test.
        # The TLS identity origin must also resolve from API/dashboard containers.
        "OIDC_SERVER_ISSUER": issuer,
        "NEXT_PUBLIC_KEYCLOAK_ISSUER": issuer,
        "KEYCLOAK_HOSTNAME": identity,
        "SMTP_HOST_DOCKER": "mailpit",
        "SMTP_PORT": "1025",
        "SMTP_FROM": "no-reply@core.test",
        "SMTP_USE_TLS": "false",
        "RAG_LLM_EXTERNAL_AUTHORIZED": "false",
        "RAG_LLM_PROVIDER": "",
        "RAG_LLM_MODEL": "",
        "RAG_LLM_OPENAI_API_KEY": "",
        "EMBEDDING_OPENAI_API_KEY": "",
        "NOTIFICATION_WEBHOOK_ALLOWED_HOSTS": "",
    }
    print(json.dumps(realm if args.artifact == "realm" else environment, indent=2))


if __name__ == "__main__":
    main()
