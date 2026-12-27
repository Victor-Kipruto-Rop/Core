#!/usr/bin/env python3
"""Configure Keycloak recovery, token rotation, authentication auditing, and alerts."""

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

FLOW = "core-reset-credentials"
THROTTLE = "core-password-reset-throttle"
SESSION_REVOCATION = "core-password-reset-sessions"
SECURITY_NOTIFICATIONS = "core-auth-security-notifications"
EVENT_RETENTION_SECONDS = 604_800
RESET_LIFESPAN_ATTRIBUTE = "actionTokenGeneratedByUserLifespan.reset-credentials"
DASHBOARD_CLIENT_ID = "data-platform-dashboard"
AUTHENTICATION_EVENTS = [
    "LOGIN",
    "LOGIN_ERROR",
    "LOGOUT",
    "REGISTER",
    "REGISTER_ERROR",
    "VERIFY_EMAIL",
    "VERIFY_EMAIL_ERROR",
    "SEND_VERIFY_EMAIL",
    "SEND_VERIFY_EMAIL_ERROR",
    "REMOVE_TOTP",
    "UPDATE_CREDENTIAL",
]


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


def integer(value: object, label: str, *, default: int) -> int:
    if value is None:
        return default
    if isinstance(value, bool):
        raise RuntimeError(f"Keycloak returned an invalid {label}")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        try:
            return int(value)
        except ValueError as error:
            raise RuntimeError(f"Keycloak returned an invalid {label}") from error
    raise RuntimeError(f"Keycloak returned an invalid {label}")


def otp_reset_branch(
    executions: list[dict[str, object]],
) -> tuple[dict[str, object], dict[str, object]]:
    """Identify the stock conditional branch by its providers, not a localized alias."""
    matches = [
        (index, step)
        for index, step in enumerate(executions)
        if step.get("providerId") == "reset-otp"
    ]
    if len(matches) != 1:
        raise RuntimeError("Expected exactly one stock OTP-reset execution in the copied flow")
    index, step = matches[0]
    level = step.get("level")
    if type(level) is not int or level < 1:
        raise RuntimeError("OTP-reset execution does not have a conditional parent")
    parent_index = next(
        (i for i in range(index - 1, -1, -1) if executions[i].get("level") == level - 1),
        None,
    )
    if parent_index is None:
        raise RuntimeError("OTP-reset execution does not have a conditional parent")
    parent = executions[parent_index]
    if parent.get("authenticationFlow") is not True or parent.get("requirement") not in {
        "CONDITIONAL",
        "DISABLED",
    }:
        raise RuntimeError("OTP-reset execution does not have a conditional parent")
    children: list[dict[str, object]] = []
    for child in executions[parent_index + 1 :]:
        child_level = child.get("level")
        if type(child_level) is not int:
            raise RuntimeError("Invalid OTP-reset execution level")
        if child_level < level:
            break
        children.append(child)
    if (
        len(children) != 2
        or any(child.get("level") != level for child in children)
        or {child.get("providerId") for child in children}
        != {"conditional-user-configured", "reset-otp"}
    ):
        raise RuntimeError("OTP-reset branch contains unexpected authentication checks")
    return parent, step


def preserve_enrolled_mfa(flow_path: str, token: str) -> None:
    """Password recovery is not authorization to replace an enrolled authenticator."""
    executions = objects(request_json(flow_path, access_token=token), "reset-flow executions")
    parent, step = otp_reset_branch(executions)
    # Disable the entire dedicated conditional branch. Leaving an enabled conditional
    # subflow with its sole action disabled prevents the stock reset flow from completing.
    # Never disable a branch containing another authentication check.
    for execution in (parent, step):
        if execution.get("requirement") != "DISABLED":
            request_json(
                flow_path,
                method="PUT",
                payload={**execution, "requirement": "DISABLED"},
                access_token=token,
            )
    verified = otp_reset_branch(
        objects(request_json(flow_path, access_token=token), "reset-flow executions")
    )
    if any(item.get("requirement") != "DISABLED" for item in verified):
        raise RuntimeError("Could not verify that password recovery preserves enrolled MFA")


def disable_dashboard_password_grant(base_url: str, realm: str, token: str) -> None:
    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    clients = objects(
        request_json(
            f"{realm_url}/clients?clientId={quote(DASHBOARD_CLIENT_ID, safe='')}",
            access_token=token,
        ),
        "dashboard clients",
    )
    client = next(
        (item for item in clients if item.get("clientId") == DASHBOARD_CLIENT_ID),
        None,
    )
    if client is None:
        raise RuntimeError("The dashboard Keycloak client is unavailable")
    if client.get("directAccessGrantsEnabled") is not True:
        return
    client_id = client.get("id")
    if not isinstance(client_id, str):
        raise RuntimeError("The dashboard Keycloak client has no identifier")
    request_json(
        f"{realm_url}/clients/{quote(client_id, safe='')}",
        method="PUT",
        payload={**client, "directAccessGrantsEnabled": False},
        access_token=token,
    )


def configure(base_url: str, realm: str, token: str) -> None:
    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    realm_data = json_object(request_json(realm_url, access_token=token), "realm representation")
    if realm_data.get("resetPasswordAllowed") is not True:
        raise RuntimeError("The Keycloak realm does not allow password recovery")
    disable_dashboard_password_grant(base_url, realm, token)

    authentication_url = f"{realm_url}/authentication"
    flows = objects(
        request_json(f"{authentication_url}/flows", access_token=token),
        "authentication flows",
    )
    if not any(item.get("alias") == FLOW for item in flows):
        source_flow = realm_data.get("resetCredentialsFlow")
        if not isinstance(source_flow, str):
            source_flow = "reset credentials"
        request_json(
            f"{authentication_url}/flows/{quote(source_flow, safe='')}/copy",
            method="POST",
            payload={"newName": FLOW},
            access_token=token,
        )

    flow_url = f"{authentication_url}/flows/{quote(FLOW, safe='')}"
    flow_path = f"{flow_url}/executions"
    executions = objects(
        request_json(flow_path, access_token=token),
        "reset-flow executions",
    )
    chooser = next(
        (step for step in executions if step.get("providerId") == "reset-credentials-choose-user"),
        None,
    )
    if chooser is None:
        raise RuntimeError("The required Choose User reset step is unavailable")

    throttle = next(
        (step for step in executions if step.get("providerId") == THROTTLE),
        None,
    )
    if throttle is None:
        request_json(
            f"{flow_url}/executions/execution",
            method="POST",
            payload={"provider": THROTTLE},
            access_token=token,
        )
        executions = objects(
            request_json(flow_path, access_token=token),
            "reset-flow executions",
        )
        throttle = next(
            (step for step in executions if step.get("providerId") == THROTTLE),
            None,
        )
    if throttle is None:
        raise RuntimeError("Keycloak did not add the password-recovery throttle")
    throttle_id = throttle.get("id")
    if not isinstance(throttle_id, str):
        raise RuntimeError("Keycloak did not add the password-recovery throttle")
    if throttle.get("requirement") != "REQUIRED":
        request_json(
            flow_path,
            method="PUT",
            payload={**throttle, "requirement": "REQUIRED"},
            access_token=token,
        )

    desired_index = integer(chooser.get("index"), "Choose User execution index", default=0) + 1
    while integer(throttle.get("index"), "throttle execution index", default=-1) > desired_index:
        request_json(
            f"{authentication_url}/executions/{quote(throttle_id, safe='')}/raise-priority",
            method="POST",
            access_token=token,
        )
        executions = objects(
            request_json(flow_path, access_token=token),
            "reset-flow executions",
        )
        throttle = next(
            (step for step in executions if step.get("providerId") == THROTTLE),
            None,
        )
        if throttle is None:
            raise RuntimeError("Keycloak lost the password-recovery throttle execution")
        throttle_id = throttle.get("id")
        if not isinstance(throttle_id, str):
            raise RuntimeError("Keycloak lost the password-recovery throttle execution")
    if integer(throttle.get("index"), "throttle execution index", default=-1) != desired_index:
        raise RuntimeError("The password-recovery throttle is not after Choose User")

    executions = objects(
        request_json(flow_path, access_token=token),
        "reset-flow executions",
    )
    email_step = next(
        (
            step
            for step in executions
            if step.get("providerId") == "reset-credential-email"
            and step.get("requirement") == "REQUIRED"
        ),
        None,
    )
    if email_step is None:
        raise RuntimeError("The required Send Reset Email step is unavailable")
    email_step_id = email_step.get("id")
    if not isinstance(email_step_id, str):
        raise RuntimeError("The required Send Reset Email step is unavailable")
    if integer(throttle.get("index"), "throttle execution index", default=-1) >= integer(
        email_step.get("index"), "reset-email execution index", default=-1
    ):
        raise RuntimeError("The recovery throttle must run before sending reset email")

    config_id = email_step.get("authenticationConfig")
    config_url = (
        f"{authentication_url}/config/{quote(config_id, safe='')}"
        if isinstance(config_id, str)
        else ""
    )
    config = (
        json_object(
            request_json(config_url, access_token=token),
            "reset-email configuration",
        )
        if config_url
        else None
    )
    raw_values: object = config.get("config", {}) if config else {}
    values = json_object(raw_values, "reset-email settings")
    if values.get("force-login") != "true":
        config_alias = (
            config.get("alias", "Core password recovery") if config else "Core password recovery"
        )
        if not isinstance(config_alias, str):
            raise RuntimeError("Keycloak returned an invalid reset-email alias")
        payload: dict[str, object] = {
            "alias": config_alias,
            "config": {**values, "force-login": "true"},
        }
        if config_url:
            request_json(config_url, method="PUT", payload=payload, access_token=token)
        else:
            request_json(
                f"{authentication_url}/executions/{quote(email_step_id, safe='')}/config",
                method="POST",
                payload=payload,
                access_token=token,
            )
    preserve_enrolled_mfa(flow_path, token)
    listeners = string_list(realm_data.get("eventsListeners"), "event-listener settings")
    enabled_types = string_list(realm_data.get("enabledEventTypes"), "event-type settings")
    reset_events = [
        "SEND_RESET_PASSWORD",
        "SEND_RESET_PASSWORD_ERROR",
        "RESET_PASSWORD",
        "RESET_PASSWORD_ERROR",
        "UPDATE_PASSWORD",
        "UPDATE_PASSWORD_ERROR",
    ]
    desired_listeners = list(
        dict.fromkeys(
            [
                *(listener for listener in listeners if listener != "jboss-logging"),
                SESSION_REVOCATION,
                SECURITY_NOTIFICATIONS,
            ]
        )
    )
    desired_types = list(dict.fromkeys([*enabled_types, *reset_events, *AUTHENTICATION_EVENTS]))
    existing_expiration = realm_data.get("eventsExpiration")
    expiration = (
        existing_expiration
        if isinstance(existing_expiration, int)
        and not isinstance(existing_expiration, bool)
        and existing_expiration > 0
        else EVENT_RETENTION_SECONDS
    )
    raw_attributes = realm_data.get("attributes")
    attributes_object = (
        json_object(raw_attributes, "realm attributes") if raw_attributes is not None else {}
    )
    attributes: dict[str, str] = {}
    for key, value in attributes_object.items():
        if not isinstance(value, str):
            raise RuntimeError("Keycloak returned invalid realm attributes")
        attributes[key] = value
    desired_attributes = {**attributes, RESET_LIFESPAN_ATTRIBUTE: "900"}
    if (
        realm_data.get("resetCredentialsFlow") != FLOW
        or realm_data.get("eventsEnabled") is not True
        or realm_data.get("eventsExpiration") != expiration
        or listeners != desired_listeners
        or enabled_types != desired_types
        or realm_data.get("revokeRefreshToken") is not True
        or realm_data.get("refreshTokenMaxReuse") != 0
        or attributes != desired_attributes
    ):
        request_json(
            realm_url,
            method="PUT",
            payload={
                "resetCredentialsFlow": FLOW,
                "eventsEnabled": True,
                "eventsExpiration": expiration,
                "enabledEventTypes": desired_types,
                "eventsListeners": desired_listeners,
                "revokeRefreshToken": True,
                "refreshTokenMaxReuse": 0,
                "attributes": desired_attributes,
            },
            access_token=token,
        )
    print(
        "Keycloak password recovery now rate-limits requests, stores security events, "
        "rotates refresh tokens, sends account security alerts, revokes sessions "
        "after password changes, and requires a fresh sign-in."
    )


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
