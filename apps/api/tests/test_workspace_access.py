from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from fastapi.routing import APIRoute
from platform_api.api.v1.endpoints.workspaces import get_workspace_access
from platform_api.api.v1.router import router as api_router
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import (
    WorkspaceContext,
    get_workspace_context,
    get_workspace_lifecycle_context,
    require_workspace_permission,
)
from platform_api.core.workspace_context import (
    get_workspace_context as workspace_context_dependency,
)
from platform_api.repositories.workspaces import WorkspaceRepository


def make_request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )


@pytest.mark.asyncio
async def test_user_workspace_context_resolves_membership_role() -> None:
    workspace_id = uuid4()
    role_id = uuid4()
    workspace = SimpleNamespace(id=workspace_id, status="active")
    user = SimpleNamespace(id=uuid4(), status="active", disabled_at=None)
    membership = SimpleNamespace(role_id=role_id, role="owner")
    role = SimpleNamespace(id=role_id, key="owner")
    permission_result = MagicMock()
    permission_result.scalars.return_value = ["workspace.read"]
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[workspace, user, membership, role]),
        execute=AsyncMock(return_value=permission_result),
    )
    principal = Principal("user-1", "user", "subject-1", "issuer", None, None)

    context = await get_workspace_context(workspace_id, make_request(), principal, session)

    assert context.workspace is workspace
    assert context.membership is membership
    assert context.role is role
    assert context.permissions == frozenset({"workspace.read"})
    assert context.correlation_id == "test-request"
    role_query = str(session.scalar.await_args_list[3].args[0])
    assert "roles.workspace_id IS NULL" in role_query
    assert "roles.workspace_id =" in role_query


@pytest.mark.asyncio
async def test_disabled_application_user_cannot_access_workspace() -> None:
    workspace_id = uuid4()
    workspace = SimpleNamespace(id=workspace_id, status="active")
    user = SimpleNamespace(id=uuid4(), status="disabled", disabled_at=object())
    session = SimpleNamespace(scalar=AsyncMock(side_effect=[workspace, user]))
    principal = Principal("user-1", "user", "subject-1", "issuer", None, None)

    with pytest.raises(HTTPException) as error:
        await get_workspace_context(workspace_id, make_request(), principal, session)

    assert error.value.status_code == 403
    assert session.scalar.await_count == 2


@pytest.mark.asyncio
async def test_api_key_is_limited_to_its_workspace() -> None:
    workspace_id = uuid4()
    workspace = SimpleNamespace(id=workspace_id, status="active")
    session = SimpleNamespace(scalar=AsyncMock(return_value=workspace))
    principal = Principal("key-1", "api_key", "key-1", None, None, None, str(workspace_id))

    context = await get_workspace_context(workspace_id, make_request(), principal, session)

    assert context.membership is None
    assert context.role is None
    assert context.permissions == frozenset()
    session.scalar.assert_awaited_once()

    principal.workspace_id = str(uuid4())
    with pytest.raises(HTTPException) as error:
        await get_workspace_context(workspace_id, make_request(), principal, session)
    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_workspace_permission_requires_a_seeded_role_permission() -> None:
    role = SimpleNamespace(id=uuid4(), key="analyst")
    context = WorkspaceContext(
        principal=Principal("user-1", "user", "subject", "issuer", None, None),
        workspace=SimpleNamespace(id=uuid4(), status="active"),
        membership=SimpleNamespace(),
        role=role,
        permissions=frozenset({"datasets.read"}),
        correlation_id="request-id",
    )

    result = await require_workspace_permission("datasets.read")(context)
    assert result is context

    with pytest.raises(HTTPException) as error:
        await require_workspace_permission("datasets.delete")(context)
    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_workspace_access_reports_membership_onboarding_state() -> None:
    workspace_id = uuid4()
    context = WorkspaceContext(
        principal=Principal("user-1", "user", "subject", "issuer", None, None),
        workspace=SimpleNamespace(id=workspace_id),
        membership=SimpleNamespace(onboarding_completed_at=None),
        role=SimpleNamespace(key="owner"),
        permissions=frozenset({"workspace.read"}),
        correlation_id="request-id",
    )

    response = await get_workspace_access(workspace_id, context)

    assert response["data"]["onboarding_completed"] is False


@pytest.mark.asyncio
async def test_workspace_repository_filters_memberships_and_paginates() -> None:
    workspace = SimpleNamespace(id=uuid4())
    rows_result = MagicMock()
    rows_result.scalars.return_value.all.return_value = [workspace]
    count_result = MagicMock()
    count_result.scalar_one.return_value = 1
    session = SimpleNamespace(execute=AsyncMock(side_effect=[rows_result, count_result]))

    rows, total = await WorkspaceRepository(session).list_for_user(
        uuid4(), page=2, page_size=10, search="analytics"
    )

    assert rows == [workspace]
    assert total == 1
    assert session.execute.await_count == 2
    query = str(session.execute.await_args_list[0].args[0])
    assert "workspace_memberships.status = :status_1" in query
    assert "LIMIT" in query
    assert "OFFSET" in query


@pytest.mark.asyncio
async def test_workspace_repository_lists_with_search_and_pagination() -> None:
    workspace = SimpleNamespace(id=uuid4())
    rows_result = MagicMock()
    rows_result.scalars.return_value.all.return_value = [workspace]
    count_result = MagicMock()
    count_result.scalar_one.return_value = 1
    session = SimpleNamespace(execute=AsyncMock(side_effect=[rows_result, count_result]))

    rows, total = await WorkspaceRepository(session).list(page=3, page_size=5, search="research")

    assert rows == [workspace]
    assert total == 1
    assert session.execute.await_count == 2
    query = str(session.execute.await_args_list[0].args[0])
    assert "workspaces.name" in query and "LIKE" in query
    assert "LIMIT" in query
    assert "OFFSET" in query


def test_workspace_routes_all_require_the_workspace_context_boundary() -> None:
    def dependency_calls(dependant: object) -> set[object]:
        calls = {getattr(dependant, "call", None)}
        for child in getattr(dependant, "dependencies", []):
            calls.update(dependency_calls(child))
        return calls

    scoped_routes = [
        route
        for route in api_router.routes
        if isinstance(route, APIRoute) and "{workspace_id}" in route.path
    ]

    assert scoped_routes
    for route in scoped_routes:
        calls = dependency_calls(route.dependant)
        assert workspace_context_dependency in calls or get_workspace_lifecycle_context in calls, (
            route.path
        )
