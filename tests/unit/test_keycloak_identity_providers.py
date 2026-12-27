import importlib.util
import os
from pathlib import Path

import pytest

SCRIPT_PATH = (
    Path(__file__).resolve().parents[2] / "infrastructure/keycloak/configure_identity_providers.py"
)
SCRIPT_SPEC = importlib.util.spec_from_file_location(
    "configure_identity_providers",
    SCRIPT_PATH,
)
assert SCRIPT_SPEC is not None and SCRIPT_SPEC.loader is not None
providers = importlib.util.module_from_spec(SCRIPT_SPEC)
SCRIPT_SPEC.loader.exec_module(providers)


def test_configure_provider_creates_a_broker_without_trusting_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, dict[str, object]]] = []

    def request_json(url: str, **kwargs: object) -> object:
        calls.append((url, kwargs))
        return [] if kwargs.get("method", "GET") == "GET" else None

    monkeypatch.setattr(providers, "request_json", request_json)
    google = providers.PROVIDERS[0]

    result = providers.configure_provider(
        "http://localhost:8080",
        "data-platform",
        "admin-token",
        google,
        "google-client",
        "google-secret",
    )

    assert result == "created"
    url, options = calls[1]
    assert url.endswith("/admin/realms/data-platform/identity-provider/instances")
    representation = options["payload"]
    assert isinstance(representation, dict)
    assert representation["providerId"] == "google"
    assert representation["enabled"] is True
    assert representation["trustEmail"] is False
    config = representation["config"]
    assert isinstance(config, dict)
    assert config["clientId"] == "google-client"
    assert config["clientSecret"] == "google-secret"


def test_configure_smtp_updates_realm_and_preserves_other_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, dict[str, object]]] = []
    realm = {
        "realm": "data-platform",
        "enabled": True,
        "smtpServer": {"host": "old-mail"},
    }

    def request_json(url: str, **kwargs: object) -> object:
        calls.append((url, kwargs))
        return realm if kwargs.get("method", "GET") == "GET" else None

    monkeypatch.setattr(providers, "request_json", request_json)

    result = providers.configure_smtp(
        "http://localhost:8080",
        "data-platform",
        "admin-token",
        host="smtp.example.test",
        port="587",
        sender="no-reply@example.test",
        display_name="Core",
        username="smtp-user",
        password="smtp-password",
        use_tls=True,
    )

    assert result == "updated"
    assert realm["enabled"] is True
    assert realm["smtpServer"] == {
        "host": "smtp.example.test",
        "port": "587",
        "from": "no-reply@example.test",
        "fromDisplayName": "Core",
        "ssl": "false",
        "starttls": "true",
        "auth": "true",
        "user": "smtp-user",
        "password": "smtp-password",
    }
    assert calls[1][1]["method"] == "PUT"


@pytest.mark.parametrize(
    ("username", "password", "port", "message"),
    [
        (
            "smtp-user",
            None,
            "1025",
            "must be set together",
        ),
        (
            None,
            None,
            "70000",
            "between 1 and 65535",
        ),
    ],
)
def test_configure_smtp_rejects_invalid_settings(
    username: str | None,
    password: str | None,
    port: str,
    message: str,
) -> None:
    with pytest.raises(ValueError, match=message):
        providers.configure_smtp(
            "http://localhost:8080",
            "data-platform",
            "admin-token",
            host="mailpit",
            port=port,
            sender="no-reply@data-platform.local",
            display_name="Core",
            username=username,
            password=password,
            use_tls=False,
        )


def test_configure_dashboard_client_adds_production_callback_origins(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, dict[str, object]]] = []
    client = {
        "id": "dashboard-client-id",
        "clientId": "data-platform-dashboard",
        "baseUrl": "http://localhost:3000",
        "redirectUris": ["http://localhost:3000/*"],
        "webOrigins": ["http://localhost:3000"],
        "attributes": {
            "post.logout.redirect.uris": "http://localhost:3000/*",
            "pkce.code.challenge.method": "S256",
        },
    }

    def request_json(url: str, **kwargs: object) -> object:
        calls.append((url, kwargs))
        return [client] if kwargs.get("method", "GET") == "GET" else None

    monkeypatch.setattr(providers, "request_json", request_json)

    result = providers.configure_dashboard_client(
        "http://localhost:8080",
        "data-platform",
        "admin-token",
        ["http://localhost:3000", "https://dashboard.example.test"],
    )

    assert result == "updated"
    payload = calls[1][1]["payload"]
    assert isinstance(payload, dict)
    assert payload["baseUrl"] == "http://localhost:3000"
    assert payload["redirectUris"] == [
        "http://localhost:3000/*",
        "http://localhost:3000/api/auth/callback",
        "https://dashboard.example.test/api/auth/callback",
    ]
    assert payload["webOrigins"] == [
        "http://localhost:3000",
        "https://dashboard.example.test",
    ]
    attributes = payload["attributes"]
    assert isinstance(attributes, dict)
    assert attributes["pkce.code.challenge.method"] == "S256"
    assert attributes["post.logout.redirect.uris"] == (
        "http://localhost:3000/*##https://dashboard.example.test/*"
    )


@pytest.mark.parametrize(
    "origin",
    ["http://dashboard.example.test", "https://dashboard.example.test/app"],
)
def test_configure_dashboard_client_rejects_insecure_or_path_origins(
    origin: str,
) -> None:
    with pytest.raises(ValueError):
        providers.normalize_dashboard_origin(origin)


def test_configure_provider_updates_existing_alias_and_replaces_masked_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, dict[str, object]]] = []
    existing = {
        "alias": "github",
        "providerId": "github",
        "enabled": False,
        "config": {
            "clientId": "old-client",
            "clientSecret": "**********",
            "defaultScope": "user:email",
        },
    }

    def request_json(url: str, **kwargs: object) -> object:
        calls.append((url, kwargs))
        if kwargs.get("method", "GET") == "GET":
            return [existing]
        return None

    monkeypatch.setattr(providers, "request_json", request_json)
    github = providers.PROVIDERS[1]

    result = providers.configure_provider(
        "http://localhost:8080",
        "data-platform",
        "admin-token",
        github,
        "github-client",
        "github-secret",
    )

    assert result == "updated"
    url, options = calls[1]
    assert url.endswith("/identity-provider/instances/github")
    assert options["method"] == "PUT"
    representation = options["payload"]
    assert isinstance(representation, dict)
    assert representation["enabled"] is True
    config = representation["config"]
    assert isinstance(config, dict)
    assert config["clientId"] == "github-client"
    assert config["clientSecret"] == "github-secret"
    assert config["defaultScope"] == "read:user user:email"
    assert representation["trustEmail"] is False
    assert representation["storeToken"] is False
    assert representation["linkOnly"] is False


def test_configure_provider_refuses_to_replace_a_different_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        providers,
        "request_json",
        lambda *_args, **_kwargs: [{"alias": "google", "providerId": "oidc"}],
    )

    with pytest.raises(RuntimeError, match="used by another provider"):
        providers.configure_provider(
            "http://localhost:8080",
            "data-platform",
            "admin-token",
            providers.PROVIDERS[0],
            "google-client",
            "google-secret",
        )


def test_admin_api_rejects_non_http_urls() -> None:
    with pytest.raises(ValueError, match="HTTP or HTTPS"):
        providers.request_json("file:///etc/passwd")


def test_env_file_loader_does_not_execute_or_expand_values(
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        'TEST_PROVIDER_VALUE="value=here"\nTEST_PROVIDER_ID=$UNEXPANDED\n',
        encoding="utf-8",
    )
    monkeypatch.delenv("TEST_PROVIDER_VALUE", raising=False)
    monkeypatch.delenv("TEST_PROVIDER_ID", raising=False)

    providers.load_env_file(env_file)

    assert os.environ["TEST_PROVIDER_VALUE"] == "value=here"
    assert os.environ["TEST_PROVIDER_ID"] == "$UNEXPANDED"
