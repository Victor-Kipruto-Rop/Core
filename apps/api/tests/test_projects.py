from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request, Response
from platform_api.api.v1.endpoints import projects as project_endpoints
from platform_api.api.v1.endpoints.projects import create_project, list_projects
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.project import (
    Project,
    ProjectEnvironment,
    ProjectEnvironmentVariable,
    ProjectMember,
)
from platform_api.schemas.projects import (
    EnvironmentVariableSet,
    ProjectCreate,
    ProjectUpdate,
)
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError


def test_project_name_must_contain_non_whitespace_characters() -> None:
    with pytest.raises(ValidationError):
        ProjectCreate(name="   ")


def make_context(*, role: str = "owner") -> WorkspaceContext:
    workspace_id = uuid4()
    membership = SimpleNamespace(id=uuid4(), user_id=uuid4())
    return WorkspaceContext(
        principal=Principal("actor", "user", "subject", "issuer", None, None),
        workspace=SimpleNamespace(id=workspace_id),
        membership=membership,
        role=SimpleNamespace(key=role),
        permissions=frozenset({"workspace.read", "workspace.update"}),
        correlation_id="project-test",
    )


def make_request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/workspaces/projects",
            "headers": [],
            "state": {"correlation_id": "project-test"},
        }
    )


@pytest.mark.asyncio
async def test_workspace_owner_can_create_audited_project() -> None:
    context = make_context()
    now = datetime.now(UTC)
    session = SimpleNamespace(add=Mock(), commit=AsyncMock(), refresh=AsyncMock())

    async def flush() -> None:
        project = session.add.call_args_list[0].args[0]
        project.id = uuid4()
        project.created_at = now
        project.updated_at = now
        project.status = "active"
        project.archived_at = None

    session.flush = AsyncMock(side_effect=flush)

    response = await create_project(
        context.workspace.id,
        ProjectCreate(name="  First project  ", description="  Initial work  "),
        make_request(),
        context,
        session,
    )

    project = session.add.call_args_list[0].args[0]
    environments = [
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], ProjectEnvironment)
    ]
    member = next(
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], ProjectMember)
    )
    audit = next(
        call.args[0]
        for call in session.add.call_args_list
        if getattr(call.args[0], "action", None) == "project.created"
    )
    assert isinstance(project, Project)
    assert project.name == "First project"
    assert project.description == "Initial work"
    assert project.workspace_id == context.workspace.id
    assert project.created_by == context.membership.user_id
    assert {environment.name for environment in environments} == {
        "development",
        "staging",
        "production",
    }
    assert member.membership_id == context.membership.id
    assert member.role == "admin"
    assert audit.action == "project.created"
    assert response["data"]["name"] == "First project"
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_only_workspace_owner_can_create_a_project() -> None:
    context = make_context(role="analyst")
    session = SimpleNamespace(add=Mock(), flush=AsyncMock(), commit=AsyncMock())

    with pytest.raises(HTTPException) as error:
        await create_project(
            context.workspace.id,
            ProjectCreate(name="First project"),
            make_request(),
            context,
            session,
        )

    assert error.value.status_code == 403
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_duplicate_project_name_returns_conflict_and_rolls_back() -> None:
    context = make_context()
    session = SimpleNamespace(
        add=Mock(),
        flush=AsyncMock(
            side_effect=IntegrityError(
                "insert",
                None,
                Exception("unique constraint"),
            )
        ),
        rollback=AsyncMock(),
        commit=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await create_project(
            context.workspace.id,
            ProjectCreate(name="First project"),
            make_request(),
            context,
            session,
        )

    assert error.value.status_code == 409
    session.rollback.assert_awaited_once()
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_project_list_is_scoped_to_the_active_workspace() -> None:
    context = make_context()
    project = Project(
        id=uuid4(),
        workspace_id=context.workspace.id,
        name="First project",
        description=None,
        created_by=context.membership.user_id,
        status="active",
        archived_at=None,
    )
    project.created_at = datetime.now(UTC)
    project.updated_at = project.created_at
    result = SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: [project]))
    session = SimpleNamespace(execute=AsyncMock(return_value=result))

    response = await list_projects(
        context.workspace.id,
        make_request(),
        context,
        session,
    )

    query = session.execute.call_args.args[0]
    assert context.workspace.id in query.compile().params.values()
    assert response["data"][0]["id"] == str(project.id)


@pytest.mark.asyncio
async def test_project_role_cannot_manage_a_project_without_permission() -> None:
    context = make_context(role="analyst")
    project = Project(
        id=uuid4(),
        workspace_id=context.workspace.id,
        name="First project",
        status="active",
    )
    grant = ProjectMember(
        project_id=project.id,
        membership_id=context.membership.id,
        role="viewer",
    )
    session = SimpleNamespace(scalar=AsyncMock(side_effect=[project, grant]))

    with pytest.raises(HTTPException) as error:
        await project_endpoints._project_for_action(
            project.id,
            context,
            session,
            "projects.update",
        )

    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_project_editor_can_update_but_viewer_cannot() -> None:
    context = make_context(role="analyst")
    project = Project(
        id=uuid4(),
        workspace_id=context.workspace.id,
        name="First project",
        description=None,
        status="active",
        archived_at=None,
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    editor_grant = ProjectMember(
        project_id=project.id,
        membership_id=context.membership.id,
        role="editor",
    )
    editor_session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[project, editor_grant, "editor"]),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    response = await project_endpoints.update_project(
        context.workspace.id,
        project.id,
        ProjectUpdate(name="Updated project"),
        make_request(),
        context,
        editor_session,
    )
    assert response["data"]["name"] == "Updated project"
    assert editor_session.commit.await_count == 1

    viewer_session = SimpleNamespace(
        scalar=AsyncMock(
            side_effect=[
                project,
                ProjectMember(
                    project_id=project.id,
                    membership_id=context.membership.id,
                    role="viewer",
                ),
            ]
        ),
        add=Mock(),
    )
    with pytest.raises(HTTPException) as error:
        await project_endpoints.update_project(
            context.workspace.id,
            project.id,
            ProjectUpdate(name="Not allowed"),
            make_request(),
            context,
            viewer_session,
        )
    assert error.value.status_code == 403
    viewer_session.add.assert_not_called()


@pytest.mark.asyncio
async def test_archive_restore_and_delete_are_audited() -> None:
    context = make_context()
    project = Project(
        id=uuid4(),
        workspace_id=context.workspace.id,
        name="First project",
        status="active",
        archived_at=None,
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=project),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
        delete=AsyncMock(),
    )
    response = await project_endpoints.archive_project(
        context.workspace.id,
        project.id,
        make_request(),
        context,
        session,
    )
    assert response["data"]["status"] == "archived"
    assert project.archived_at is not None
    assert session.add.call_args.args[0].action == "project.archived"

    response = await project_endpoints.restore_project(
        context.workspace.id,
        project.id,
        make_request(),
        context,
        session,
    )
    assert response["data"]["status"] == "active"
    assert project.archived_at is None
    assert session.add.call_args.args[0].action == "project.restored"

    response_object = Response()
    response = await project_endpoints.delete_project(
        context.workspace.id,
        project.id,
        make_request(),
        response_object,
        context,
        session,
    )
    assert response.status_code == 204
    session.delete.assert_awaited_once_with(project)
    assert session.add.call_args.args[0].action == "project.deleted"


@pytest.mark.asyncio
async def test_environment_variable_is_encrypted_and_never_returned(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = make_context()
    project = Project(
        id=uuid4(),
        workspace_id=context.workspace.id,
        name="First project",
        status="active",
    )
    environment = ProjectEnvironment(
        id=uuid4(),
        project_id=project.id,
        name="development",
        configuration={},
    )
    monkeypatch.setattr(
        project_endpoints,
        "_environment_for_action",
        AsyncMock(return_value=(environment, project)),
    )
    encrypt = AsyncMock(return_value=("ciphertext", "v1"))
    monkeypatch.setattr(project_endpoints, "encrypt_credential_value", encrypt)
    now = datetime.now(UTC)

    async def refresh(row: ProjectEnvironmentVariable) -> None:
        row.updated_at = now

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(side_effect=refresh),
    )
    response = await project_endpoints.set_environment_variable(
        context.workspace.id,
        environment.id,
        "SERVICE_TOKEN",
        EnvironmentVariableSet(value="plain-secret"),
        make_request(),
        context,
        session,
    )

    variable = next(
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], ProjectEnvironmentVariable)
    )
    assert variable.encrypted_value == "ciphertext"
    assert variable.encryption_key_version == "v1"
    assert response["data"]["name"] == "SERVICE_TOKEN"
    assert "plain-secret" not in str(response)
    assert "value" not in response["data"]
    encrypt.assert_awaited_once_with(
        "plain-secret",
        context.workspace.id,
        variable.id,
    )


def test_environment_resource_limits_have_bounded_values() -> None:
    from platform_api.schemas.projects import ProjectEnvironmentUpdate

    with pytest.raises(ValidationError):
        ProjectEnvironmentUpdate(cpu_millis=0)

    with pytest.raises(ValidationError):
        ProjectEnvironmentUpdate(memory_mb=1048577)

    with pytest.raises(ValidationError, match="encrypted environment variables"):
        ProjectEnvironmentUpdate(
            configuration={"credentials": {"service_token": "must-not-be-plain"}}
        )
