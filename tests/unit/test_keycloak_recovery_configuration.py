import importlib
import sys
from pathlib import Path

import pytest

SCRIPT_DIR = Path(__file__).resolve().parents[2] / "infrastructure/keycloak"
sys.path.insert(0, str(SCRIPT_DIR))
try:
    configure_recovery_codes = importlib.import_module("configure_recovery_codes")
finally:
    sys.path.remove(str(SCRIPT_DIR))


def subflow(alias: str, level: int) -> dict[str, object]:
    return {
        "authenticationFlow": True,
        "requirement": "CONDITIONAL",
        "displayName": alias,
        "level": level,
    }


def execution(provider: str, level: int, requirement: str = "REQUIRED") -> dict[str, object]:
    return {"providerId": provider, "requirement": requirement, "level": level}


@pytest.mark.parametrize(
    ("alias", "otp_requirement"),
    [
        ("core-browser Browser - Conditional OTP", "REQUIRED"),
        ("core-browser Browser - Conditional 2FA", "ALTERNATIVE"),
        ("Tenant-specific MFA", "REQUIRED"),
    ],
)
def test_resolves_conditional_subflow_from_its_executions(alias: str, otp_requirement: str) -> None:
    assert (
        configure_recovery_codes.conditional_otp_subflow(
            [
                subflow("form", 0),
                execution("auth-username-password-form", 1),
                subflow(alias, 1),
                execution("conditional-user-configured", 2),
                execution("auth-otp-form", 2, otp_requirement),
                subflow("unrelated subflow", 1),
                execution("conditional-user-configured", 2),
            ]
        )
        == alias
    )


@pytest.mark.parametrize(
    "steps",
    [
        [
            subflow("first subflow", 0),
            execution("conditional-user-configured", 1),
            subflow("sibling subflow", 0),
            execution("auth-otp-form", 1),
        ],
        [
            subflow("first subflow", 0),
            execution("conditional-user-configured", 1),
            execution("auth-otp-form", 1),
            subflow("second subflow", 0),
            execution("conditional-user-configured", 1),
            execution("auth-otp-form", 1),
        ],
    ],
)
def test_rejects_mismatched_or_ambiguous_subflows(steps: list[dict[str, object]]) -> None:
    with pytest.raises(RuntimeError, match="exactly one conditional OTP"):
        configure_recovery_codes.conditional_otp_subflow(steps)


def test_rejects_invalid_levels() -> None:
    with pytest.raises(RuntimeError, match="invalid browser execution level"):
        configure_recovery_codes.conditional_otp_subflow([{"level": True}])
