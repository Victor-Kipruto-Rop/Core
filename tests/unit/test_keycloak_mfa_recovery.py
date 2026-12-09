import importlib.util
import json
import sys
from pathlib import Path

import pytest

SCRIPT_PATH = Path(__file__).resolve().parents[2] / "infrastructure/keycloak/recover_lost_mfa.py"
sys.path.insert(0, str(SCRIPT_PATH.parent))
SCRIPT_SPEC = importlib.util.spec_from_file_location("recover_lost_mfa", SCRIPT_PATH)
assert SCRIPT_SPEC is not None and SCRIPT_SPEC.loader is not None
mfa_recovery = importlib.util.module_from_spec(SCRIPT_SPEC)
SCRIPT_SPEC.loader.exec_module(mfa_recovery)


def test_recovery_requires_identity_verification_and_approval(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    requests: list[str] = []
    monkeypatch.setattr(
        mfa_recovery,
        "request_json",
        lambda url, **_kwargs: requests.append(url),
    )

    with pytest.raises(RuntimeError, match="identity verification"):
        mfa_recovery.recover(
            "http://localhost:8080",
            "data-platform",
            "admin-token",
            username="mfa-user",
            case_reference="CASE-123",
            initiated_by="operator",
            identity_verified=False,
            recovery_authorized=True,
        )
    with pytest.raises(RuntimeError, match="approved recovery case"):
        mfa_recovery.recover(
            "http://localhost:8080",
            "data-platform",
            "admin-token",
            username="mfa-user",
            case_reference="CASE-123",
            initiated_by="operator",
            identity_verified=True,
            recovery_authorized=False,
        )

    assert requests == []


def test_recovery_removes_only_mfa_credentials_and_requires_reenrollment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user = {
        "id": "user-123",
        "username": "mfa-user",
        "enabled": True,
        "emailVerified": True,
        "requiredActions": ["UPDATE_PROFILE"],
    }
    credentials = [
        {"id": "otp-1", "type": "otp", "secretData": "private-totp-secret"},
        {
            "id": "recovery-1",
            "type": "recovery-authn-codes",
            "secretData": "private-recovery-secret",
        },
        {"id": "password-1", "type": "password"},
    ]
    calls: list[tuple[str, str, dict[str, object] | None]] = []

    def request_json(
        url: str,
        *,
        method: str = "GET",
        payload: dict[str, object] | None = None,
        **_kwargs: object,
    ) -> object:
        calls.append((url, method, payload))
        if url.endswith("/users?username=mfa-user&exact=true"):
            return [user]
        if url.endswith("/users/user-123/credentials"):
            return credentials
        if "/users/user-123/credentials/" in url and method == "DELETE":
            credential_id = url.rsplit("/", 1)[-1]
            credentials[:] = [
                credential for credential in credentials if credential["id"] != credential_id
            ]
            return None
        if url.endswith("/users/user-123") and method == "GET":
            return {**user, "requiredActions": list(mfa_recovery.REQUIRED_ACTIONS)}
        return None

    monkeypatch.setattr(mfa_recovery, "request_json", request_json)
    result = mfa_recovery.recover(
        "http://localhost:8080",
        "data-platform",
        "admin-token",
        username="mfa-user",
        case_reference="CASE-123",
        initiated_by="named-operator",
        identity_verified=True,
        recovery_authorized=True,
    )

    updated_user = next(
        payload
        for url, method, payload in calls
        if url.endswith("/users/user-123") and method == "PUT"
    )
    assert updated_user is not None
    assert updated_user["requiredActions"] == [
        "UPDATE_PROFILE",
        "CONFIGURE_TOTP",
        "CONFIGURE_RECOVERY_AUTHN_CODES",
    ]
    deleted_urls = {url for url, method, _payload in calls if method == "DELETE"}
    assert any(url.endswith("/credentials/otp-1") for url in deleted_urls)
    assert any(url.endswith("/credentials/recovery-1") for url in deleted_urls)
    assert not any(url.endswith("/credentials/password-1") for url in deleted_urls)
    assert any(url.endswith("/users/user-123/logout") for url, _, _ in calls)
    assert any("attack-detection/brute-force/users/user-123" in url for url in deleted_urls)
    assert result["removed_credential_types"] == ["otp", "recovery-authn-codes"]
    serialized = json.dumps(result)
    assert "private-totp-secret" not in serialized
    assert "private-recovery-secret" not in serialized


def test_recovery_rejects_disabled_or_unverified_accounts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        mfa_recovery,
        "request_json",
        lambda *_args, **_kwargs: [
            {
                "id": "user-123",
                "username": "mfa-user",
                "enabled": True,
                "emailVerified": False,
            }
        ],
    )

    with pytest.raises(RuntimeError, match="verified email"):
        mfa_recovery.recover(
            "http://localhost:8080",
            "data-platform",
            "admin-token",
            username="mfa-user",
            case_reference="CASE-123",
            initiated_by="named-operator",
            identity_verified=True,
            recovery_authorized=True,
        )
