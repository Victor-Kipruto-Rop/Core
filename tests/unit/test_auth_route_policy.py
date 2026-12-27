"""Guard the API's explicit public-route and workspace-permission boundaries."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from platform_api.core.auth import get_principal
from platform_api.core.workspace_context import (
    get_workspace_context,
    get_workspace_lifecycle_context,
    require_workspace_permission,
)
from platform_api.main import app

PUBLIC_ROUTES = {
    ("GET", "/api/v1/connectors"),
    ("GET", "/api/v1/connectors/{connector_id}"),
    ("GET", "/api/v1/status/summary"),
    ("GET", "/api/v1/status"),
    ("GET", "/api/v1/status/services/{slug}/uptime"),
    ("POST", "/api/v1/invitations/preview"),
    ("POST", "/api/v1/contact"),
    ("GET", "/api/v1/version"),
}
LIFECYCLE_ROUTES = {
    ("GET", "/api/v1/workspaces/{workspace_id}/lifecycle"),
    ("PATCH", "/api/v1/workspaces/{workspace_id}/status"),
    ("DELETE", "/api/v1/workspaces/{workspace_id}"),
}


def dependencies(dependant: Dependant) -> list[Dependant]:
    result = [dependant]
    for child in dependant.dependencies:
        result.extend(dependencies(child))
    return result


def test_every_domain_route_is_authenticated_or_explicitly_public() -> None:
    routes = [
        route
        for route in app.routes
        if isinstance(route, APIRoute) and route.path.startswith("/api/v1")
    ]
    actual_public = {
        (method, route.path)
        for route in routes
        if all(node.call is not get_principal for node in dependencies(route.dependant))
        for method in route.methods or set()
    }
    assert actual_public == PUBLIC_ROUTES


def test_every_workspace_route_uses_a_permission_gate() -> None:
    for route in app.routes:
        if not isinstance(route, APIRoute) or "{workspace_id}" not in route.path:
            continue
        calls = [node.call for node in dependencies(route.dependant)]
        if any((method, route.path) in LIFECYCLE_ROUTES for method in route.methods or set()):
            assert get_workspace_lifecycle_context in calls, route.path
        else:
            assert get_workspace_context in calls, route.path
        assert any(
            getattr(call, "__qualname__", "").startswith("require_workspace_permission.")
            for call in calls
        ), route.path


@pytest.mark.parametrize(
    "permission_key",
    ("workspace.read", "workspace.update", "workspace.delete"),
)
async def test_lifecycle_permissions_reject_members_without_permission(
    permission_key: str,
) -> None:
    guard = require_workspace_permission(permission_key, allow_suspended=True)
    context = SimpleNamespace(
        permissions=frozenset(),
        workspace=SimpleNamespace(id=uuid4()),
    )

    with pytest.raises(HTTPException) as error:
        await guard(context)

    assert error.value.status_code == 403
