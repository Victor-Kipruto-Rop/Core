"""Exercise the staging renderer through its CLI without creating services."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
RENDERER = ROOT / "scripts/render-private-staging.py"
BASE = ROOT / "infrastructure/keycloak/data-platform-realm.json"


def render(
    artifact: str,
    dashboard: str = "https://dashboard.core.test",
    api: str = "https://api.core.test",
    identity: str = "https://id.core.test",
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603 - fixed local interpreter and renderer, no shell
        [
            sys.executable,
            str(RENDERER),
            "--artifact",
            artifact,
            "--dashboard",
            dashboard,
            "--api",
            api,
            "--identity",
            identity,
        ],
        capture_output=True,
        text=True,
        check=False,
    )


def test_realm_preserves_auth_policy_with_exact_staging_callbacks() -> None:
    before = BASE.read_bytes()
    result = render("realm")
    assert result.returncode == 0, result.stderr
    realm = json.loads(result.stdout)
    base = json.loads(before)
    client = realm["clients"][0]
    assert client["redirectUris"] == ["https://dashboard.core.test/api/auth/callback"]
    assert client["webOrigins"] == ["https://dashboard.core.test"]
    assert client["attributes"]["post.logout.redirect.uris"] == (
        "https://dashboard.core.test##https://dashboard.core.test/"
    )
    assert client["attributes"]["pkce.code.challenge.method"] == "S256"
    assert not client["directAccessGrantsEnabled"]
    assert not client["implicitFlowEnabled"]
    assert realm["sslRequired"] == "all"
    assert realm["smtpServer"]["host"] == "mailpit"
    assert realm["smtpServer"]["from"] == "no-reply@core.test"
    assert not realm.get("users")
    assert not realm.get("identityProviders")
    for key in ("passwordPolicy", "verifyEmail", "bruteForceProtected", "eventsListeners"):
        assert realm[key] == base[key]
    assert realm["clients"][1] == base["clients"][1]
    assert client["protocolMappers"] == base["clients"][0]["protocolMappers"]
    assert BASE.read_bytes() == before


def test_public_and_server_origins_consistent() -> None:
    result = render("environment")
    assert result.returncode == 0, result.stderr
    env = json.loads(result.stdout)
    assert env["APP_ENV"] == env["NEXT_PUBLIC_APP_ENV"] == "staging"
    assert env["API_CORS_ORIGINS"] == env["DASHBOARD_PUBLIC_URL"] == env["NEXT_PUBLIC_APP_URL"]
    assert env["API_BASE_URL"] == env["NEXT_PUBLIC_API_BASE_URL"]
    assert env["OIDC_ISSUER"] == env["OIDC_SERVER_ISSUER"] == env["NEXT_PUBLIC_KEYCLOAK_ISSUER"]
    assert env["OIDC_ISSUER"] == "https://id.core.test/realms/data-platform"
    assert env["RAG_LLM_EXTERNAL_AUTHORIZED"] == "false"
    assert not env["RAG_LLM_OPENAI_API_KEY"]
    assert not env["EMBEDDING_OPENAI_API_KEY"]


@pytest.mark.parametrize(
    "origin",
    [
        "http://dashboard.core.test",
        "https://localhost",
        "https://127.0.0.1",
        "https://api.pesaguard.co.ke",
        "https://dashboard.core.test:443",
        "https://dashboard.core.test/",
        "https://dashboard.core.test/callback",
        "https://dashboard.core.test?x=y",
        "https://dashboard.core.test#fragment",
        "https://user:pass@dashboard.core.test",
        "https://*.core.test",
        "https://DASHBOARD.core.test",
        "https://dashboard..test",
    ],
)
def test_invalid_or_nonprivate_origin_fails_without_output(origin: str) -> None:
    result = render("realm", dashboard=origin)
    assert result.returncode != 0
    assert not result.stdout


def test_shared_origin_rejected() -> None:
    result = render("environment", api="https://dashboard.core.test")
    assert result.returncode != 0
    assert not result.stdout
