from typing import cast

from ..models.core import Workspace


def configured_member_limit(workspace: Workspace) -> int | None:
    raw_limits = workspace.settings.get("limits", {})
    if not isinstance(raw_limits, dict) or not all(
        isinstance(key, str) for key in cast(dict[object, object], raw_limits)
    ):
        raise ValueError("Workspace limits must be an object.")
    limits: dict[str, object] = {}
    for key, value in cast(dict[object, object], raw_limits).items():
        if isinstance(key, str):
            limits[key] = value
    value = limits.get("max_members")
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise ValueError("Workspace member limit must be a positive integer.")
    return value
