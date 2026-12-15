import re
from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.credential_crypto import CredentialCryptoError, encrypt_credential_value
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.core import User, WorkspaceMembership
from ....models.project import (
    Project,
    ProjectEnvironment,
    ProjectEnvironmentVariable,
    ProjectMember,
)
from ....schemas.projects import (
    EnvironmentVariableResponse,
    EnvironmentVariableSet,
    ProjectCreate,
    ProjectEnvironmentResponse,
    ProjectEnvironmentUpdate,
    ProjectMemberCreate,
    ProjectMemberResponse,
    ProjectResponse,
    ProjectUpdate,
)

router = APIRouter(prefix="/workspaces/{workspace_id}/projects", tags=["projects"])
ENVIRONMENTS = ("development", "staging", "production")
ENVIRONMENT_VARIABLE_NAME = re.compile(r"^[A-Z_][A-Z0-9_]{0,127}$")

PROJECT_ROLE_PERMISSIONS = {
    "admin": frozenset(
        {
            "projects.read",
            "projects.update",
            "projects.archive",
            "projects.delete",
            "projects.members.manage",
            "environments.read",
            "environments.manage",
            "environment_variables.manage",
            "project_resources.manage",
        }
    ),
    "editor": frozenset(
        {
            "projects.read",
            "projects.update",
            "environments.read",
            "environments.manage",
            "environment_variables.manage",
            "project_resources.manage",
        }
    ),
    "viewer": frozenset({"projects.read", "environments.read"}),
}


def _request_id(request: Request) -> str:
    return getattr(request.state, "correlation_id", "unknown")


def _audit(
    context: WorkspaceContext,
    request: Request,
    action: str,
    resource_id: UUID,
    summary: str,
) -> AuditLog:
    return AuditLog(
        workspace_id=context.workspace.id,
        actor_id=context.membership.user_id if context.membership else None,
        actor_type=context.principal.principal_type,
        action=action,
        resource_type="project",
        resource_id=resource_id,
        outcome="success",
        request_id=_request_id(request),
        change_summary=summary,
        metadata_={},
        created_at=datetime.now(UTC),
    )


def _is_workspace_admin(context: WorkspaceContext) -> bool:
    return context.role is not None and context.role.key in {"owner", "administrator"}


async def _project_payload(
    project: Project,
    context: WorkspaceContext,
    session: AsyncSession,
) -> dict[str, object]:
    access_role = None
    if _is_workspace_admin(context):
        access_role = "admin"
    elif context.membership is not None:
        access_role = await session.scalar(
            select(ProjectMember.role).where(
                ProjectMember.project_id == project.id,
                ProjectMember.membership_id == context.membership.id,
            )
        )
    payload = ProjectResponse.model_validate(project).model_copy(
        update={"access_role": access_role}
    )
    return payload.model_dump(mode="json")


async def _project_for_action(
    project_id: UUID,
    context: WorkspaceContext,
    session: AsyncSession,
    permission: str,
) -> Project:
    project = await session.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.workspace_id == context.workspace.id,
        )
    )
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")

    if context.membership is None:
        if permission not in context.permissions:
            raise HTTPException(status_code=403, detail="Project permission required")
        return project

    if _is_workspace_admin(context):
        return project

    grant = await session.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.membership_id == context.membership.id,
        )
    )
    if grant is None or permission not in PROJECT_ROLE_PERMISSIONS[grant.role]:
        raise HTTPException(status_code=403, detail="Project permission required")
    return project


async def _environment_for_action(
    environment_id: UUID,
    context: WorkspaceContext,
    session: AsyncSession,
    permission: str,
) -> tuple[ProjectEnvironment, Project]:
    environment = await session.scalar(
        select(ProjectEnvironment).where(ProjectEnvironment.id == environment_id)
    )
    if environment is None:
        raise HTTPException(status_code=404, detail="Project environment not found")
    project = await _project_for_action(environment.project_id, context, session, permission)
    if permission != "environments.read" and project.status != "active":
        raise HTTPException(status_code=409, detail="Archived projects are read-only")
    return environment, project


def _require_create_permission(context: WorkspaceContext) -> None:
    if context.membership is None:
        if "projects.create" not in context.permissions:
            raise HTTPException(status_code=403, detail="Project creation permission required")
        return
    if "projects.create" not in context.permissions and (
        context.role is None or context.role.key not in {"owner", "administrator"}
    ):
        raise HTTPException(status_code=403, detail="Workspace administrator required")


@router.get("")
async def list_projects(
    workspace_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
    include_archived: bool = False,
) -> dict[str, object]:
    query = select(Project).where(Project.workspace_id == context.workspace.id)
    if not include_archived:
        query = query.where(Project.status == "active")
    if context.membership is None:
        if "projects.read" not in context.permissions:
            raise HTTPException(status_code=403, detail="Project permission required")
    elif not _is_workspace_admin(context):
        query = query.join(ProjectMember).where(
            ProjectMember.membership_id == context.membership.id,
            ProjectMember.role.in_(("admin", "editor", "viewer")),
        )
    projects = (await session.execute(query.order_by(Project.created_at.desc()))).scalars().all()
    return {
        "data": [await _project_payload(project, context, session) for project in projects],
        "meta": {"request_id": _request_id(request)},
    }


@router.post("", status_code=201)
async def create_project(
    workspace_id: UUID,
    payload: ProjectCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    _require_create_permission(context)
    project = Project(
        workspace_id=context.workspace.id,
        name=payload.name,
        description=payload.description,
        created_by=context.membership.user_id if context.membership else None,
    )
    session.add(project)
    try:
        await session.flush()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="A project with this name already exists in the workspace.",
        ) from error

    for environment_name in ENVIRONMENTS:
        session.add(
            ProjectEnvironment(
                project_id=project.id,
                name=environment_name,
                configuration={},
            )
        )
    if context.membership is not None:
        session.add(
            ProjectMember(
                project_id=project.id,
                membership_id=context.membership.id,
                role="admin",
                granted_by=context.membership.user_id,
            )
        )
    session.add(_audit(context, request, "project.created", project.id, "Project created"))
    await session.commit()
    await session.refresh(project)
    return {
        "data": await _project_payload(project, context, session),
        "meta": {"request_id": _request_id(request)},
    }


@router.get("/{project_id}")
async def get_project(
    workspace_id: UUID,
    project_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    project = await _project_for_action(project_id, context, session, "projects.read")
    return {
        "data": await _project_payload(project, context, session),
        "meta": {"request_id": _request_id(request)},
    }


@router.patch("/{project_id}")
async def update_project(
    workspace_id: UUID,
    project_id: UUID,
    payload: ProjectUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    project = await _project_for_action(project_id, context, session, "projects.update")
    if project.status != "active":
        raise HTTPException(status_code=409, detail="Restore the project before editing it")
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is not None:
        project.name = changes["name"]
    if "description" in changes:
        project.description = changes["description"]
    session.add(_audit(context, request, "project.updated", project.id, "Project updated"))
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="A project with this name already exists in the workspace.",
        ) from error
    await session.refresh(project)
    return {
        "data": await _project_payload(project, context, session),
        "meta": {"request_id": _request_id(request)},
    }


@router.post("/{project_id}/archive")
async def archive_project(
    workspace_id: UUID,
    project_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    project = await _project_for_action(project_id, context, session, "projects.archive")
    if project.status == "archived":
        raise HTTPException(status_code=409, detail="Project is already archived")
    project.status = "archived"
    project.archived_at = datetime.now(UTC)
    session.add(_audit(context, request, "project.archived", project.id, "Project archived"))
    await session.commit()
    await session.refresh(project)
    return {
        "data": await _project_payload(project, context, session),
        "meta": {"request_id": _request_id(request)},
    }


@router.post("/{project_id}/restore")
async def restore_project(
    workspace_id: UUID,
    project_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    project = await _project_for_action(project_id, context, session, "projects.archive")
    if project.status == "active":
        raise HTTPException(status_code=409, detail="Project is already active")
    project.status = "active"
    project.archived_at = None
    session.add(_audit(context, request, "project.restored", project.id, "Project restored"))
    await session.commit()
    await session.refresh(project)
    return {
        "data": await _project_payload(project, context, session),
        "meta": {"request_id": _request_id(request)},
    }


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    workspace_id: UUID,
    project_id: UUID,
    request: Request,
    response: Response,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    project = await _project_for_action(project_id, context, session, "projects.delete")
    session.add(
        _audit(context, request, "project.deleted", project.id, "Project permanently deleted")
    )
    await session.delete(project)
    await session.commit()
    response.status_code = 204
    return response


@router.get("/{project_id}/environments")
async def list_environments(
    workspace_id: UUID,
    project_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _project_for_action(project_id, context, session, "environments.read")
    environments = (
        (
            await session.execute(
                select(ProjectEnvironment)
                .where(ProjectEnvironment.project_id == project_id)
                .order_by(ProjectEnvironment.name)
            )
        )
        .scalars()
        .all()
    )
    return {
        "data": [
            ProjectEnvironmentResponse.model_validate(environment).model_dump(mode="json")
            for environment in environments
        ],
        "meta": {"request_id": _request_id(request)},
    }


@router.patch("/environments/{environment_id}")
async def update_environment(
    workspace_id: UUID,
    environment_id: UUID,
    payload: ProjectEnvironmentUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    environment = await session.scalar(
        select(ProjectEnvironment).where(ProjectEnvironment.id == environment_id)
    )
    if environment is None:
        raise HTTPException(status_code=404, detail="Project environment not found")
    project = await _project_for_action(
        environment.project_id,
        context,
        session,
        "environments.read",
    )
    if project.status != "active":
        raise HTTPException(status_code=409, detail="Archived projects are read-only")
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="At least one environment setting is required")
    if "configuration" in changes:
        await _project_for_action(
            project.id,
            context,
            session,
            "environments.manage",
        )
    if any(
        field in changes
        for field in ("cpu_millis", "memory_mb", "storage_mb", "max_concurrent_runs")
    ):
        await _project_for_action(
            project.id,
            context,
            session,
            "project_resources.manage",
        )
    if "configuration" in changes and changes["configuration"] is not None:
        environment.configuration = changes["configuration"]
    for field in ("cpu_millis", "memory_mb", "storage_mb", "max_concurrent_runs"):
        if field in changes:
            setattr(environment, field, changes[field])
    session.add(
        _audit(
            context,
            request,
            "project.environment.updated",
            project.id,
            f"{environment.name.title()} environment configuration updated",
        )
    )
    await session.commit()
    await session.refresh(environment)
    return {
        "data": ProjectEnvironmentResponse.model_validate(environment).model_dump(mode="json"),
        "meta": {"request_id": _request_id(request)},
    }


@router.get("/environments/{environment_id}/variables")
async def list_environment_variables(
    workspace_id: UUID,
    environment_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    environment, _project = await _environment_for_action(
        environment_id,
        context,
        session,
        "environments.read",
    )
    variables = (
        (
            await session.execute(
                select(ProjectEnvironmentVariable)
                .where(ProjectEnvironmentVariable.environment_id == environment.id)
                .order_by(ProjectEnvironmentVariable.name)
            )
        )
        .scalars()
        .all()
    )
    return {
        "data": [
            EnvironmentVariableResponse(
                name=variable.name,
                configured=True,
                updated_at=variable.updated_at,
            ).model_dump(mode="json")
            for variable in variables
        ],
        "meta": {"request_id": _request_id(request)},
    }


@router.put("/environments/{environment_id}/variables/{name}")
async def set_environment_variable(
    workspace_id: UUID,
    environment_id: UUID,
    name: str,
    payload: EnvironmentVariableSet,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    environment, project = await _environment_for_action(
        environment_id,
        context,
        session,
        "environment_variables.manage",
    )
    if not ENVIRONMENT_VARIABLE_NAME.fullmatch(name):
        raise HTTPException(
            status_code=422,
            detail="Variable names must use uppercase letters, digits, and underscores.",
        )
    variable = await session.scalar(
        select(ProjectEnvironmentVariable).where(
            ProjectEnvironmentVariable.environment_id == environment.id,
            ProjectEnvironmentVariable.name == name,
        )
    )
    if variable is None:
        variable = ProjectEnvironmentVariable(
            id=uuid4(),
            environment_id=environment.id,
            name=name,
            encrypted_value="",
            encryption_key_version="",
        )
    try:
        encrypted_value, key_version = await encrypt_credential_value(
            payload.value.get_secret_value(),
            context.workspace.id,
            variable.id,
        )
    except CredentialCryptoError as error:
        raise HTTPException(
            status_code=503,
            detail="Environment variable encryption is unavailable.",
        ) from error
    variable.encrypted_value = encrypted_value
    variable.encryption_key_version = key_version
    session.add(variable)
    session.add(
        _audit(
            context,
            request,
            "project.environment_variable.updated",
            project.id,
            f"Environment variable {name} configured for {environment.name}",
        )
    )
    await session.commit()
    await session.refresh(variable)
    return {
        "data": EnvironmentVariableResponse(
            name=variable.name,
            configured=True,
            updated_at=variable.updated_at,
        ).model_dump(mode="json"),
        "meta": {"request_id": _request_id(request)},
    }


@router.delete(
    "/environments/{environment_id}/variables/{name}",
    status_code=204,
)
async def delete_environment_variable(
    workspace_id: UUID,
    environment_id: UUID,
    name: str,
    request: Request,
    response: Response,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    environment, project = await _environment_for_action(
        environment_id,
        context,
        session,
        "environment_variables.manage",
    )
    variable = await session.scalar(
        select(ProjectEnvironmentVariable).where(
            ProjectEnvironmentVariable.environment_id == environment.id,
            ProjectEnvironmentVariable.name == name,
        )
    )
    if variable is None:
        raise HTTPException(status_code=404, detail="Environment variable not found")
    await session.delete(variable)
    session.add(
        _audit(
            context,
            request,
            "project.environment_variable.deleted",
            project.id,
            f"Environment variable {name} removed from {environment.name}",
        )
    )
    await session.commit()
    response.status_code = 204
    return response


@router.get("/{project_id}/members")
async def list_project_members(
    workspace_id: UUID,
    project_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _project_for_action(project_id, context, session, "projects.members.manage")
    rows = (
        await session.execute(
            select(ProjectMember, WorkspaceMembership, User)
            .join(WorkspaceMembership, WorkspaceMembership.id == ProjectMember.membership_id)
            .join(User, User.id == WorkspaceMembership.user_id)
            .where(
                ProjectMember.project_id == project_id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
            )
            .order_by(User.display_name)
        )
    ).all()
    return {
        "data": [
            ProjectMemberResponse(
                membership_id=membership.id,
                user_id=user.id,
                email=user.email,
                display_name=user.display_name,
                role=member.role,
            ).model_dump(mode="json")
            for member, membership, user in rows
        ],
        "meta": {"request_id": _request_id(request)},
    }


@router.put("/{project_id}/members")
async def set_project_member(
    workspace_id: UUID,
    project_id: UUID,
    payload: ProjectMemberCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    project = await _project_for_action(project_id, context, session, "projects.members.manage")
    membership = await session.scalar(
        select(WorkspaceMembership).where(
            WorkspaceMembership.id == payload.membership_id,
            WorkspaceMembership.workspace_id == context.workspace.id,
            WorkspaceMembership.status == "active",
            WorkspaceMembership.suspended_at.is_(None),
        )
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Active workspace member not found")
    member = await session.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.membership_id == membership.id,
        )
    )
    if member is None:
        member = ProjectMember(
            project_id=project.id,
            membership_id=membership.id,
            role=payload.role,
            granted_by=context.membership.user_id if context.membership else None,
        )
        session.add(member)
    else:
        member.role = payload.role
    session.add(
        _audit(
            context,
            request,
            "project.member.permission_updated",
            project.id,
            "Project access updated",
        )
    )
    await session.commit()
    user = await session.scalar(select(User).where(User.id == membership.user_id))
    if user is None:
        raise HTTPException(status_code=404, detail="Workspace member identity not found")
    return {
        "data": ProjectMemberResponse(
            membership_id=membership.id,
            user_id=user.id,
            email=user.email,
            display_name=user.display_name,
            role=payload.role,
        ).model_dump(mode="json"),
        "meta": {"request_id": _request_id(request)},
    }


@router.delete("/{project_id}/members/{membership_id}", status_code=204)
async def remove_project_member(
    workspace_id: UUID,
    project_id: UUID,
    membership_id: UUID,
    request: Request,
    response: Response,
    context: WorkspaceContext = Depends(require_workspace_permission("workspace.read")),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    project = await _project_for_action(project_id, context, session, "projects.members.manage")
    member = await session.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.membership_id == membership_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=404, detail="Project member not found")
    if context.membership is not None and member.membership_id == context.membership.id:
        raise HTTPException(status_code=409, detail="You cannot remove your own project access")
    await session.delete(member)
    session.add(
        _audit(
            context,
            request,
            "project.member.permission_removed",
            project.id,
            "Project access removed",
        )
    )
    await session.commit()
    response.status_code = 204
    return response
