#!/usr/bin/env python3
"""Revoke a verified user's lost MFA factors and require secure re-enrollment."""

import argparse
import json
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import TypeGuard, cast
from urllib.parse import quote, urlencode

from configure_identity_providers import (
    DEFAULT_ENV_FILE,
    get_admin_token,
    load_env_file,
    request_json,
)

MFA_CREDENTIAL_TYPES = frozenset({"otp", "recovery-authn-codes"})
REQUIRED_ACTIONS = ("CONFIGURE_TOTP", "CONFIGURE_RECOVERY_AUTHN_CODES")
CASE_REFERENCE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{2,127}")


def is_string_keyed_object(value: object) -> TypeGuard[dict[str, object]]:
    if not isinstance(value, dict):
        return False
    raw_value = cast(dict[object, object], value)
    return all(isinstance(key, str) for key in raw_value)


def is_object_list(value: object) -> TypeGuard[list[object]]:
    return isinstance(value, list)


def is_string_list(value: object) -> TypeGuard[list[str]]:
    return is_object_list(value) and all(isinstance(item, str) for item in value)


def json_object(value: object, label: str) -> dict[str, object]:
    if not is_string_keyed_object(value):
        raise RuntimeError(f"Keycloak returned an invalid {label} object")
    return value


def objects(value: object, label: str) -> list[dict[str, object]]:
    if not is_object_list(value):
        raise RuntimeError(f"Keycloak returned an invalid {label} list")
    return [json_object(item, label) for item in value]


def string_list(value: object, label: str) -> list[str]:
    if not is_string_list(value):
        raise RuntimeError(f"Keycloak returned an invalid {label}")
    return value


def recover(
    base_url: str,
    realm: str,
    token: str,
    *,
    username: str,
    case_reference: str,
    initiated_by: str,
    identity_verified: bool,
    recovery_authorized: bool,
) -> dict[str, object]:
    if not identity_verified:
        raise RuntimeError("Independent identity verification must be confirmed first")
    if not recovery_authorized:
        raise RuntimeError("An approved recovery case must be confirmed first")
    if not CASE_REFERENCE.fullmatch(case_reference):
        raise RuntimeError("Use a non-sensitive case reference of 3-128 safe characters")
    if not username.strip() or not initiated_by.strip():
        raise RuntimeError("A target username and named operator are required")

    realm_url = f"{base_url}/admin/realms/{quote(realm, safe='')}"
    user_query = urlencode({"username": username, "exact": "true"})
    users = objects(
        request_json(f"{realm_url}/users?{user_query}", access_token=token),
        "user search",
    )
    if len(users) != 1:
        raise RuntimeError("The exact Keycloak username did not resolve to one account")
    user = users[0]
    user_id = user.get("id")
    if not isinstance(user_id, str) or not user_id:
        raise RuntimeError("Keycloak returned a user without an ID")
    if user.get("enabled") is not True or user.get("emailVerified") is not True:
        raise RuntimeError("MFA recovery requires an enabled account with a verified email address")

    user_url = f"{realm_url}/users/{quote(user_id, safe='')}"
    credentials_url = f"{user_url}/credentials"
    credentials = objects(
        request_json(credentials_url, access_token=token),
        "credential",
    )
    removable: list[tuple[str, str]] = []
    for credential in credentials:
        credential_type = credential.get("type")
        credential_id = credential.get("id")
        if credential_type in MFA_CREDENTIAL_TYPES:
            if not isinstance(credential_id, str) or not credential_id:
                raise RuntimeError("Keycloak returned an MFA credential without an ID")
            removable.append((credential_id, str(credential_type)))

    existing_actions = string_list(user.get("requiredActions", []), "required actions")
    required_actions = list(dict.fromkeys([*existing_actions, *REQUIRED_ACTIONS]))
    request_json(
        user_url,
        method="PUT",
        payload={**user, "requiredActions": required_actions},
        access_token=token,
    )
    request_json(
        f"{user_url}/logout",
        method="POST",
        access_token=token,
    )
    for credential_id, _ in removable:
        request_json(
            f"{credentials_url}/{quote(credential_id, safe='')}",
            method="DELETE",
            access_token=token,
        )
    request_json(
        f"{realm_url}/attack-detection/brute-force/users/{quote(user_id, safe='')}",
        method="DELETE",
        access_token=token,
    )

    updated_user = json_object(
        request_json(user_url, access_token=token),
        "updated user",
    )
    updated_actions = string_list(
        updated_user.get("requiredActions", []),
        "updated required actions",
    )
    if not set(REQUIRED_ACTIONS).issubset(updated_actions):
        raise RuntimeError("Keycloak did not persist the required MFA re-enrollment actions")
    remaining_credentials = objects(
        request_json(credentials_url, access_token=token),
        "remaining credential",
    )
    if any(item.get("type") in MFA_CREDENTIAL_TYPES for item in remaining_credentials):
        raise RuntimeError("Keycloak did not remove all previous MFA credentials")

    return {
        "event": "mfa_recovery.completed",
        "case_reference": case_reference,
        "target_user_id": user_id,
        "target_username": username,
        "initiated_by": initiated_by,
        "removed_credential_types": sorted({kind for _, kind in removable}),
        "required_actions": list(REQUIRED_ACTIONS),
        "timestamp_utc": datetime.now(UTC).isoformat(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=DEFAULT_ENV_FILE)
    parser.add_argument("--username", required=True, help="Exact Keycloak username to recover")
    parser.add_argument("--case-reference", required=True, help="Non-sensitive support case ID")
    parser.add_argument(
        "--identity-verified",
        action="store_true",
        required=True,
        help="Confirm independent identity verification was completed",
    )
    parser.add_argument(
        "--recovery-authorized",
        action="store_true",
        required=True,
        help="Confirm the recovery request was approved",
    )
    args = parser.parse_args()
    load_env_file(args.env_file)
    admin_username = os.environ.get("KEYCLOAK_ADMIN_USERNAME", "")
    admin_password = os.environ.get("KEYCLOAK_ADMIN_PASSWORD", "")
    if not admin_username or not admin_password:
        raise SystemExit("Set Keycloak admin credentials in the environment or .env file")

    base_url = os.environ.get("KEYCLOAK_BASE_URL", "http://localhost:8080").rstrip("/")
    realm = os.environ.get("KEYCLOAK_REALM", "data-platform")
    event = recover(
        base_url,
        realm,
        get_admin_token(base_url, admin_username, admin_password),
        username=args.username,
        case_reference=args.case_reference,
        initiated_by=admin_username,
        identity_verified=args.identity_verified,
        recovery_authorized=args.recovery_authorized,
    )
    print(json.dumps(event, sort_keys=True))


if __name__ == "__main__":
    main()
