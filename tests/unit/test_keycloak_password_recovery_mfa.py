"""A password reset must not silently replace an already-enrolled factor."""

import importlib
import sys
from pathlib import Path

import pytest

SCRIPT_DIR = Path(__file__).resolve().parents[2] / "infrastructure/keycloak"
sys.path.insert(0, str(SCRIPT_DIR))
try:
    recovery = importlib.import_module("configure_password_recovery")
finally:
    sys.path.remove(str(SCRIPT_DIR))


def stock_flow() -> list[dict[str, object]]:
    return [
        {"id": "password", "providerId": "reset-password", "requirement": "REQUIRED", "level": 0},
        {"id": "branch", "authenticationFlow": True, "requirement": "CONDITIONAL", "level": 0},
        {
            "id": "condition",
            "providerId": "conditional-user-configured",
            "requirement": "REQUIRED",
            "level": 1,
        },
        {"id": "otp", "providerId": "reset-otp", "requirement": "REQUIRED", "level": 1},
    ]


def test_password_recovery_disables_only_the_otp_reset_branch_and_is_idempotent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    steps = stock_flow()
    updates: list[dict[str, object]] = []

    def request(
        url: str,
        *,
        access_token: str,
        method: str = "GET",
        payload: dict[str, object] | None = None,
    ) -> object:
        assert url.endswith("/flows/core-reset-credentials/executions")
        if method == "PUT":
            assert payload is not None
            updates.append(payload)
            assert payload["id"] in {"otp", "branch"}
            next(step for step in steps if step["id"] == payload["id"])["requirement"] = payload[
                "requirement"
            ]
        return [dict(step) for step in steps]

    monkeypatch.setattr(recovery, "request_json", request)
    url = "https://id.example.test/flows/core-reset-credentials/executions"
    recovery.preserve_enrolled_mfa(url, "fixture")
    recovery.preserve_enrolled_mfa(url, "fixture")
    assert [item["id"] for item in updates] == ["branch", "otp"]
    assert steps[0]["requirement"] == "REQUIRED"
    assert steps[1]["requirement"] == "DISABLED"
    assert steps[2]["requirement"] == "REQUIRED"
    assert steps[3]["requirement"] == "DISABLED"


def test_unknown_or_unverified_reset_flow_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(recovery, "request_json", lambda *args, **kwargs: [])
    with pytest.raises(RuntimeError, match="exactly one"):
        recovery.preserve_enrolled_mfa("fixture", "fixture")
    changed = stock_flow() + [
        {"id": "other", "providerId": "auth-otp-form", "requirement": "REQUIRED", "level": 1}
    ]
    monkeypatch.setattr(recovery, "request_json", lambda *args, **kwargs: changed)
    with pytest.raises(RuntimeError, match="unexpected authentication checks"):
        recovery.preserve_enrolled_mfa("fixture", "fixture")
    monkeypatch.setattr(recovery, "request_json", lambda *args, **kwargs: stock_flow())
    with pytest.raises(RuntimeError, match="Could not verify"):
        recovery.preserve_enrolled_mfa("fixture", "fixture")
