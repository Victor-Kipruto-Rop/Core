#!/usr/bin/env python3
"""Enable Keycloak's supported recovery-code authenticator in the Core realm."""

import argparse
import os
from pathlib import Path
from typing import TypeGuard, cast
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
MFA_ENROLLMENT_EVENT = "UPDATE_TOTP"


def is_string_keyed_object(value: object) -> TypeGuard[dict[str, object]]:
    if not isinstance(value, dict):
        return False
    # JSON object keys are unknown until validated below.
    raw_value = cast(dict[object, object], value)
    return all(isinstance(key, str) for key in raw_value)


def is_object_list(value: object) -> TypeGuard[list[object]]:
    return isinstance(value, list)


def json_object(value: object, label: str) -> dict[str, object]:
    if not is_string_keyed_object(value):
        raise RuntimeError(f"Keycloak returned an invalid {label} object")
    return value


def objects(value: object, label: str) -> list[dict[str, object]]:
    if not is_object_list(value):
        raise RuntimeError(f"Keycloak returned an invalid {label} list")
    return [json_object(item, label) for item in value]


def string_list(value: object, label: str) -> list[str]:
    if value is None:
        return []
    if not is_object_list(value):
        raise RuntimeError(f"Keycloak returned invalid {label}")
    result: list[str] = []
    for item in value:
        if not isinstance(item, str):
            raise RuntimeError(f"Keycloak returned invalid {label}")
        result.append(item)
    return result


def conditional_otp_subflow(executions: list[dict[str, object]]) -> str:
    """Find the conditional parent of both the OTP form and its required check."""
    parents: dict[int, tuple[int, str, str]] = {}
    providers: dict[tuple[int, str, str], dict[str, list[object]]] = {}
    for index, step in enumerate(executions):
        level = step.get("level")
        if type(level) is not int or level < 0:
            raise RuntimeError("Keycloak returned an invalid browser execution level")
        parents = {
            parent_level: parent for parent_level, parent in parents.items() if parent_level < level
        }
        alias = step.get("displayName")
        if step.get("authenticationFlow") is True:
            requirement = step.get("requirement")
            if not isinstance(alias, str) or not alias or not isinstance(requirement, str):
                raise RuntimeError("Keycloak returned an invalid browser subflow")
            parents[level] = (index, alias, requirement)
        parent = parents.get(level - 1)
        provider = step.get("providerId")
        if parent is not None and isinstance(provider, str):
            providers.setdefault(parent, {}).setdefault(provider, []).append(
                step.get("requirement")
            )

    candidates = [
        alias
        for (_, alias, requirement), steps in providers.items()
        if requirement == "CONDITIONAL"
        and steps.get("conditional-user-configured") == ["REQUIRED"]
        and steps.get("auth-otp-form") in (["REQUIRED"], ["ALTERNATIVE"])
    ]
    if len(candidates) != 1:
        raise RuntimeError("Expected exactly one conditional OTP browser subflow")
    return candidates[0]


def configure(base_url: str, realm: str, token: str) -> None:
    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    root = f"{realm_url}/authentication"
    info = json_object(
        request_json(f"{base_url}/admin/serverinfo", access_token=token),
        "server information",
    )
    system_info = json_object(info.get("systemInfo"), "system information")
    version_value = system_info.get("version")
    if not isinstance(version_value, str):
        raise RuntimeError("Keycloak did not return server version information")
    version = version_value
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
    browser_executions = objects(
        request_json(f"{root}/flows/{ROOT_FLOW}/executions", access_token=token),
        "browser executions",
    )
    otp_subflow = conditional_otp_subflow(browser_executions)
    flow_path = f"{root}/flows/{quote(otp_subflow, safe='')}/executions"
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
            f"{flow_path}/execution",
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
    realm_config = json_object(request_json(realm_url, access_token=token), "realm configuration")
    event_types = string_list(realm_config.get("enabledEventTypes"), "event-type settings")
    desired_event_types = list(dict.fromkeys([*event_types, MFA_ENROLLMENT_EVENT]))
    updates: dict[str, object] = {}
    if realm_config.get("browserFlow") != ROOT_FLOW:
        updates["browserFlow"] = ROOT_FLOW
    if realm_config.get("eventsEnabled") is not True or event_types != desired_event_types:
        updates["eventsEnabled"] = True
        updates["enabledEventTypes"] = desired_event_types
    if realm_config.get("adminEventsEnabled") is not True:
        updates["adminEventsEnabled"] = True
    if realm_config.get("adminEventsDetailsEnabled") is not False:
        updates["adminEventsDetailsEnabled"] = False
    if updates:
        request_json(realm_url, method="PUT", payload=updates, access_token=token)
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
