#!/usr/bin/env python3
"""Enable Keycloak's supported recovery-code authenticator in the Core realm."""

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

ACTION = "CONFIGURE_RECOVERY_AUTHN_CODES"
AUTHENTICATOR = "auth-recovery-authn-code-form"
ROOT_FLOW = "core-browser"
FLOW = "core-browser Browser - Conditional OTP"


def objects(value: object, label: str) -> list[dict[str, object]]:
    if not isinstance(value, list) or not all(isinstance(item, dict) for item in value):
        raise RuntimeError(f"Keycloak returned an invalid {label} list")
    return value


def configure(base_url: str, realm: str, token: str) -> None:
    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    root = f"{realm_url}/authentication"
    info = request_json(f"{base_url}/admin/serverinfo", access_token=token)
    if not isinstance(info, dict) or not isinstance(info.get("systemInfo"), dict):
        raise RuntimeError("Keycloak did not return server version information")
    version = str(info["systemInfo"].get("version", ""))
    try:
        major, minor = (int(part) for part in version.split(".")[:2])
    except ValueError as error:
        raise RuntimeError("Keycloak returned an invalid server version") from error
    if (major, minor) < (26, 3):
        raise RuntimeError("Supported recovery codes require Keycloak 26.3.0 or newer")
    actions = objects(
        request_json(f"{root}/required-actions", access_token=token),
        "required actions",
    )
    action = next((item for item in actions if item.get("alias") == ACTION), None)
    if action is None:
        available = objects(
            request_json(f"{root}/unregistered-required-actions", access_token=token),
            "unregistered required actions",
        )
        provider = next((item for item in available if item.get("providerId") == ACTION), None)
        if provider is None:
            raise RuntimeError(
                "This Keycloak server does not provide supported recovery codes. "
                "Use Keycloak 26.3.0 or newer."
            )
        request_json(
            f"{root}/register-required-action",
            method="POST",
            payload={"providerId": ACTION, "name": "Recovery Authentication Codes"},
            access_token=token,
        )
        actions = objects(
            request_json(f"{root}/required-actions", access_token=token),
            "required actions",
        )
        action = next((item for item in actions if item.get("alias") == ACTION), None)
    if action is None:
        raise RuntimeError("Keycloak did not register its recovery-code action")
    if not action.get("enabled"):
        request_json(
            f"{root}/required-actions/{ACTION}",
            method="PUT",
            payload={**action, "enabled": True, "defaultAction": False},
            access_token=token,
        )

    flows = objects(request_json(f"{root}/flows", access_token=token), "flows")
    if not any(item.get("alias") == ROOT_FLOW for item in flows):
        request_json(
            f"{root}/flows/browser/copy",
            method="POST",
            payload={"newName": ROOT_FLOW},
            access_token=token,
        )
    flow_path = f"{root}/flows/{quote(FLOW, safe='')}/executions"
    executions = objects(request_json(flow_path, access_token=token), "MFA executions")
    otp = next((item for item in executions if item.get("providerId") == "auth-otp-form"), None)
    condition = next(
        (item for item in executions if item.get("providerId") == "conditional-user-configured"),
        None,
    )
    if otp is None or condition is None or condition.get("requirement") != "REQUIRED":
        raise RuntimeError("The expected conditional OTP browser flow is unavailable")
    recovery = next(
        (item for item in executions if item.get("providerId") == AUTHENTICATOR),
        None,
    )
    if recovery is None:
        request_json(
            f"{root}/flows/{quote(FLOW, safe='')}/executions/execution",
            method="POST",
            payload={"provider": AUTHENTICATOR},
            access_token=token,
        )
        executions = objects(request_json(flow_path, access_token=token), "MFA executions")
        recovery = next(
            (item for item in executions if item.get("providerId") == AUTHENTICATOR),
            None,
        )
    if recovery is None:
        raise RuntimeError("Keycloak did not add the recovery-code authenticator")
    for execution in (otp, recovery):
        if execution.get("requirement") != "ALTERNATIVE":
            request_json(
                flow_path,
                method="PUT",
                payload={**execution, "requirement": "ALTERNATIVE"},
                access_token=token,
            )
    realm_config = request_json(realm_url, access_token=token)
    if not isinstance(realm_config, dict):
        raise RuntimeError("Keycloak did not return realm configuration")
    if realm_config.get("browserFlow") != ROOT_FLOW:
        request_json(
            realm_url,
            method="PUT",
            payload={"browserFlow": ROOT_FLOW},
            access_token=token,
        )
    print("Keycloak recovery-code action and MFA alternatives configured.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=DEFAULT_ENV_FILE)
    args = parser.parse_args()
    load_env_file(args.env_file)
    username = os.environ.get("KEYCLOAK_ADMIN_USERNAME", "")
    password = os.environ.get("KEYCLOAK_ADMIN_PASSWORD", "")
    if not username or not password:
        raise SystemExit("Set Keycloak admin credentials in the environment or .env file")
    base_url = os.environ.get("KEYCLOAK_BASE_URL", "http://localhost:8080").rstrip("/")
    realm = os.environ.get("KEYCLOAK_REALM", "data-platform")
    configure(base_url, realm, get_admin_token(base_url, username, password))


if __name__ == "__main__":
    main()
