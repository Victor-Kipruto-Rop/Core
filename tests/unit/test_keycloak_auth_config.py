import importlib.util
import json
import sys
from pathlib import Path

SCRIPT_PATH = (
    Path(__file__).resolve().parents[2] / "infrastructure/keycloak/configure_password_recovery.py"
)
sys.path.insert(0, str(SCRIPT_PATH.parent))
SCRIPT_SPEC = importlib.util.spec_from_file_location(
    "configure_password_recovery",
    SCRIPT_PATH,
)
assert SCRIPT_SPEC is not None and SCRIPT_SPEC.loader is not None
password_recovery = importlib.util.module_from_spec(SCRIPT_SPEC)
SCRIPT_SPEC.loader.exec_module(password_recovery)


def test_keycloak_realm_rotates_refresh_tokens_and_records_auth_events() -> None:
    realm_path = (
        Path(__file__).resolve().parents[2] / "infrastructure/keycloak/data-platform-realm.json"
    )
    realm = json.loads(realm_path.read_text(encoding="utf-8"))
    dashboard = next(
        client for client in realm["clients"] if client["clientId"] == "data-platform-dashboard"
    )

    assert realm["revokeRefreshToken"] is True
    assert realm["refreshTokenMaxReuse"] == 0
    assert realm["bruteForceProtected"] is True
    assert {"LOGIN", "LOGIN_ERROR", "REGISTER", "VERIFY_EMAIL"} <= set(realm["enabledEventTypes"])
    assert dashboard["directAccessGrantsEnabled"] is False


def test_keycloak_realm_retains_password_and_mfa_audit_events() -> None:
    realm_path = (
        Path(__file__).resolve().parents[2] / "infrastructure/keycloak/data-platform-realm.json"
    )
    realm = json.loads(realm_path.read_text(encoding="utf-8"))

    assert {
        "RESET_PASSWORD",
        "UPDATE_PASSWORD",
        "UPDATE_TOTP",
        "REMOVE_TOTP",
    } <= set(realm["enabledEventTypes"])
    assert realm["eventsEnabled"] is True
    assert realm["eventsExpiration"] >= 86400


def test_keycloak_security_notification_listener_is_packaged_and_enabled() -> None:
    root = Path(__file__).resolve().parents[2]
    realm = json.loads(
        (root / "infrastructure/keycloak/data-platform-realm.json").read_text(encoding="utf-8")
    )
    listeners_file = (
        root / "infrastructure/keycloak/extensions/password-recovery/src/main/resources/"
        "META-INF/services/org.keycloak.events.EventListenerProviderFactory"
    )

    assert "core-auth-security-notifications" in realm["eventsListeners"]
    assert (
        "com.core.keycloak.passwordrecovery.AuthSecurityNotificationEventListenerFactory"
        in listeners_file.read_text(encoding="utf-8")
    )
    assert (root / "infrastructure/keycloak/themes/core/email/html/security-alert.ftl").is_file()
    assert (root / "infrastructure/keycloak/themes/core/email/text/security-alert.ftl").is_file()


def test_existing_keycloak_client_disables_direct_password_grants(
    monkeypatch,
) -> None:
    calls: list[tuple[str, dict[str, object]]] = []

    def request_json(url: str, **kwargs: object) -> object:
        calls.append((url, kwargs))
        return [
            {
                "id": "dashboard-client-id",
                "clientId": "data-platform-dashboard",
                "directAccessGrantsEnabled": True,
            }
        ]

    monkeypatch.setattr(password_recovery, "request_json", request_json)
    password_recovery.disable_dashboard_password_grant(
        "https://identity.example.test",
        "data-platform",
        "admin-token",
    )

    assert len(calls) == 2
    url, options = calls[1]
    assert url.endswith("/clients/dashboard-client-id")
    assert options["method"] == "PUT"
    payload = options["payload"]
    assert isinstance(payload, dict)
    assert payload["directAccessGrantsEnabled"] is False
