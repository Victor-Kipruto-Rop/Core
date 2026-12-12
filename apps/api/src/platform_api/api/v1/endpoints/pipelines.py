import asyncio
import hashlib
import json
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import cast
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from kombu.exceptions import OperationalError
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog, OutboxEvent
from ....models.connector import DataSource
from ....models.pipeline import (
    Pipeline,
    PipelineDraft,
    PipelineRun,
    PipelineSchedule,
    PipelineScheduleOccurrence,
    PipelineVersion,
)
from ....orchestration.dag import TASK_TYPES, DagValidationError, validate_definition
from ....orchestration.templates import (
    PIPELINE_TEMPLATES,
    build_template_definition,
    pipeline_template_metadata,
)
from ....repositories.resources import PipelineRepository
from ....schemas.resources import (
    PipelineCreate,
    PipelineDraftWrite,
    PipelineResponse,
    PipelineUpdate,
    PipelineVersionCreate,
    PipelineVersionResponse,
)

router = APIRouter(tags=["pipelines"])


class PipelineRunCreate(BaseModel):
    parameters: dict[str, object] = Field(default_factory=dict)
    timeout_seconds: int = Field(default=300, ge=1, le=86400)
    max_attempts: int = Field(default=1, ge=1, le=10)

    @model_validator(mode="after")
    def validate_parameters(self) -> "PipelineRunCreate":
        encoded = json.dumps(self.parameters, separators=(",", ":"), default=str)
        if len(encoded.encode("utf-8")) > 32_768:
            raise ValueError("Execution parameters exceed the 32 KiB limit.")
        if _contains_sensitive_value(self.parameters):
            raise ValueError("Execution parameters must not contain credentials.")
        return self


class PipelineTemplateInstantiate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=255)
    source_id: UUID


async def _load_locked_pipeline(
    session: AsyncSession, workspace_id: UUID, pipeline_id: UUID
) -> Pipeline:
    pipeline = await session.scalar(
        select(Pipeline)
        .where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    return pipeline


async def _load_published_version(
    session: AsyncSession, pipeline: Pipeline
) -> PipelineVersion | None:
    if pipeline.published_version_id is None:
        return None
    return await session.scalar(
        select(PipelineVersion).where(
            PipelineVersion.id == pipeline.published_version_id,
            PipelineVersion.pipeline_id == pipeline.id,
            PipelineVersion.workspace_id == pipeline.workspace_id,
            PipelineVersion.published_at.is_not(None),
        )
    )


def _record_lifecycle_audit(
    session: AsyncSession,
    request: Request,
    context: WorkspaceContext,
    pipeline: Pipeline,
    action: str,
    summary: str,
) -> None:
    session.add(
        AuditLog(
            workspace_id=pipeline.workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action=action,
            resource_type="pipeline",
            resource_id=pipeline.id,
            outcome="success",
            request_id=context.correlation_id or getattr(request.state, "correlation_id", None),
            change_summary=summary,
            metadata={},
            created_at=datetime.now(UTC),
        )
    )


async def _validate_resources(
    session: AsyncSession, workspace_id: UUID, definition: dict[str, object]
) -> dict[str, object]:
    try:
        order = validate_definition(definition)
    except DagValidationError as exc:
        return {
            "valid": False,
            "errors": exc.errors,
            "warnings": [],
            "execution_order": [],
        }

    errors: list[dict[str, str]] = []
    nodes_value = definition.get("nodes", [])
    nodes = cast(list[object], nodes_value) if isinstance(nodes_value, list) else []
    for raw_node in nodes:
        if isinstance(raw_node, Mapping):
            node = cast(Mapping[str, object], raw_node)
            if node.get("type") not in {
                "source.extract",
                "source.test_connection",
                "source.discover_schema",
            }:
                continue
            config = node.get("config")
            config_mapping = cast(dict[str, object], config) if isinstance(config, dict) else {}
            source_id = config_mapping.get("source_id")
            try:
                parsed_id = UUID(str(source_id))
            except ValueError:
                errors.append(
                    {
                        "code": "invalid_source_id",
                        "message": (
                            f"Node '{node.get('id', 'unknown')}' has an invalid source id."
                        ),
                    }
                )
                continue
            source = await session.scalar(
                select(DataSource).where(
                    DataSource.id == parsed_id,
                    DataSource.workspace_id == workspace_id,
                    DataSource.deleted_at.is_(None),
                )
            )
            if source is None:
                errors.append(
                    {
                        "code": "source_unavailable",
                        "message": (
                            f"Node '{node.get('id', 'unknown')}' references an unavailable source."
                        ),
                    }
                )
    return {
        "valid": not errors,
        "errors": errors,
        "warnings": [],
        "execution_order": order,
    }


def _definition_changed_paths(left: object, right: object, path: str = "$") -> list[str]:
    if isinstance(left, Mapping) and isinstance(right, Mapping):
        left_mapping = cast(Mapping[str, object], left)
        right_mapping = cast(Mapping[str, object], right)
        changed: list[str] = []
        for key in sorted(set(left_mapping) | set(right_mapping)):
            child_path = f"{path}.{key}" if key.isidentifier() else f"{path}[{json.dumps(key)}]"
            if key not in left_mapping or key not in right_mapping:
                changed.append(child_path)
            else:
                changed.extend(
                    _definition_changed_paths(left_mapping[key], right_mapping[key], child_path)
                )
        return changed
    if isinstance(left, list) and isinstance(right, list):
        left_items = cast(list[object], left)
        right_items = cast(list[object], right)
        changed: list[str] = []
        for index in range(max(len(left_items), len(right_items))):
            child_path = f"{path}[{index}]"
            if index >= len(left_items) or index >= len(right_items):
                changed.append(child_path)
            else:
                changed.extend(
                    _definition_changed_paths(left_items[index], right_items[index], child_path)
                )
        return changed
    if type(cast(object, left)) is not type(right) or left != right:
        return [path]
    return []


@router.get("/workspaces/{workspace_id}/pipelines")
async def list_pipelines(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows, total = await PipelineRepository(session).list(workspace_id, page, page_size, search)
    return {
        "data": [PipelineResponse.model_validate(row).model_dump(mode="json") for row in rows],
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipeline-templates")
async def list_pipeline_templates(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
) -> dict[str, object]:
    return {
        "data": [pipeline_template_metadata(template) for template in PIPELINE_TEMPLATES],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/workspaces/{workspace_id}/pipelines/from-template/{template_key}", status_code=201)
async def create_pipeline_from_template(
    workspace_id: UUID,
    template_key: str,
    payload: PipelineTemplateInstantiate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if "data_sources.read" not in context.permissions:
        raise HTTPException(403, "Reading data sources is required to use this template.")
    template = next(
        (candidate for candidate in PIPELINE_TEMPLATES if candidate.key == template_key),
        None,
    )
    if template is None:
        raise ResourceNotFound("The requested pipeline template was not found.")
    source = await session.scalar(
        select(DataSource).where(
            DataSource.id == payload.source_id,
            DataSource.workspace_id == workspace_id,
            DataSource.deleted_at.is_(None),
        )
    )
    if source is None:
        raise ResourceNotFound("The requested data source was not found.")
    existing = await session.scalar(
        select(Pipeline).where(
            Pipeline.workspace_id == workspace_id,
            Pipeline.name == payload.name,
            Pipeline.deleted_at.is_(None),
        )
    )
    if existing is not None:
        raise ConflictError("A pipeline with this name already exists.")

    definition = build_template_definition(template_key, str(payload.source_id))
    validation = await _validate_resources(session, workspace_id, definition)
    if validation["valid"] is not True:
        raise ConflictError("The pipeline template is not valid for this workspace.")

    pipeline = Pipeline(
        workspace_id=workspace_id,
        name=payload.name,
        description=template.description,
        status="draft",
        created_by=context.membership.user_id if context.membership else None,
    )
    session.add(pipeline)
    await session.flush()
    canonical = json.dumps(definition, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    version = PipelineVersion(
        workspace_id=workspace_id,
        pipeline_id=pipeline.id,
        version_number=1,
        definition=definition,
        configuration_hash=hashlib.sha256(canonical.encode("utf-8")).hexdigest(),
        change_description=f"Created from template: {template.name}",
        created_by=context.membership.user_id if context.membership else None,
    )
    session.add(version)
    await session.flush()
    pipeline.current_version_id = version.id
    _record_lifecycle_audit(
        session,
        request,
        context,
        pipeline,
        "pipeline.created_from_template",
        f"Created from template: {template.name}",
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace_id,
            event_type="pipeline.version_created",
            aggregate_type="pipeline_version",
            aggregate_id=version.id,
            payload={"pipeline_id": str(pipeline.id), "version_number": version.version_number},
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(pipeline)
    await session.refresh(version)
    return {
        "data": {
            "pipeline": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
            "version": PipelineVersionResponse.model_validate(version).model_dump(mode="json"),
            "template_key": template.key,
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipelines", status_code=201)
async def create_pipeline(
    workspace_id: UUID,
    payload: PipelineCreate,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    existing = await session.scalar(
        select(Pipeline).where(
            Pipeline.workspace_id == workspace_id,
            Pipeline.name == payload.name,
            Pipeline.deleted_at.is_(None),
        )
    )
    if existing:
        raise ConflictError("A pipeline with this name already exists.")
    pipeline = Pipeline(workspace_id=workspace_id, **payload.model_dump())
    session.add(pipeline)
    await session.commit()
    await session.refresh(pipeline)
    return {
        "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}")
async def get_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await PipelineRepository(session).get(workspace_id, pipeline_id)
    if row is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    return {
        "data": PipelineResponse.model_validate(row).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}/draft")
async def get_pipeline_draft(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await PipelineRepository(session).get(workspace_id, pipeline_id)
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    draft = await session.scalar(
        select(PipelineDraft).where(
            PipelineDraft.workspace_id == workspace_id,
            PipelineDraft.pipeline_id == pipeline_id,
        )
    )
    if draft is not None:
        definition = draft.definition
        revision = draft.revision
        updated_at = draft.updated_at.isoformat()
    else:
        version = (
            await PipelineRepository(session).get_version(
                workspace_id, pipeline_id, pipeline.current_version_id
            )
            if pipeline.current_version_id is not None
            else None
        )
        definition: dict[str, object] = (
            version.definition
            if version is not None
            else {"schema_version": 1, "nodes": [], "edges": []}
        )
        revision = 0
        updated_at = None
    return {
        "data": {
            "definition": definition,
            "revision": revision,
            "updated_at": updated_at,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.put("/workspaces/{workspace_id}/pipelines/{pipeline_id}/draft")
async def save_pipeline_draft(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: PipelineDraftWrite,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status == "archived":
        raise ConflictError("An archived pipeline cannot be edited.")
    draft = await session.scalar(
        select(PipelineDraft)
        .where(
            PipelineDraft.workspace_id == workspace_id,
            PipelineDraft.pipeline_id == pipeline_id,
        )
        .with_for_update()
    )
    now = datetime.now(UTC)
    if draft is None:
        if payload.expected_revision != 0:
            raise ConflictError("The pipeline draft changed; reload it before saving.")
        draft = PipelineDraft(
            workspace_id=workspace_id,
            pipeline_id=pipeline_id,
            revision=1,
            definition=payload.definition,
            updated_by=context.membership.user_id if context.membership else None,
        )
        session.add(draft)
    else:
        if draft.revision != payload.expected_revision:
            raise ConflictError("The pipeline draft changed; reload it before saving.")
        draft.definition = payload.definition
        draft.revision += 1
        draft.updated_by = context.membership.user_id if context.membership else None
        draft.updated_at = now
    _record_lifecycle_audit(
        session,
        request,
        context,
        pipeline,
        "pipeline.draft_saved",
        f"Pipeline draft autosaved at revision {draft.revision}",
    )
    await session.commit()
    await session.refresh(draft)
    return {
        "data": {
            "definition": draft.definition,
            "revision": draft.revision,
            "updated_at": draft.updated_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.patch("/workspaces/{workspace_id}/pipelines/{pipeline_id}")
async def update_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: PipelineUpdate,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    values = payload.model_dump(exclude_unset=True)
    if "name" in values and values["name"] is None:
        raise ConflictError("Pipeline name cannot be null.")
    for field, value in values.items():
        setattr(row, field, value)
    await session.commit()
    await session.refresh(row)
    return {
        "data": PipelineResponse.model_validate(row).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions")
async def list_versions(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    rows = await PipelineRepository(session).list_versions(workspace_id, pipeline_id)
    return {
        "data": [
            PipelineVersionResponse.model_validate(row).model_dump(mode="json") for row in rows
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions", status_code=201)
async def create_version(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: PipelineVersionCreate,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await session.scalar(
        select(Pipeline)
        .where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    if pipeline.status == "archived":
        raise ConflictError("An archived pipeline cannot be edited.")
    canonical = json.dumps(
        payload.definition, sort_keys=True, separators=(",", ":"), ensure_ascii=True
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    number = await PipelineRepository(session).next_version_number(pipeline_id)
    version = PipelineVersion(
        workspace_id=workspace_id,
        pipeline_id=pipeline_id,
        version_number=number,
        definition=payload.definition,
        configuration_hash=digest,
        change_description=payload.change_description,
    )
    session.add(version)
    await session.flush()
    pipeline.current_version_id = version.id
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_type="development",
            action="pipeline.version_created",
            resource_type="pipeline_version",
            resource_id=version.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary=f"Pipeline version {number} created",
            metadata={},
            created_at=datetime.now(UTC),
        )
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace_id,
            event_type="pipeline.version_created",
            aggregate_type="pipeline_version",
            aggregate_id=version.id,
            payload={"pipeline_id": str(pipeline_id), "version_number": number},
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
    )
    draft = await session.scalar(
        select(PipelineDraft).where(
            PipelineDraft.workspace_id == workspace_id,
            PipelineDraft.pipeline_id == pipeline_id,
        )
    )
    if draft is not None:
        await session.delete(draft)
    await session.commit()
    await session.refresh(version)
    return {
        "data": PipelineVersionResponse.model_validate(version).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions/compare")
async def compare_pipeline_versions(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    base_version_id: UUID,
    target_version_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    base = await PipelineRepository(session).get_version(workspace_id, pipeline_id, base_version_id)
    target = await PipelineRepository(session).get_version(
        workspace_id, pipeline_id, target_version_id
    )
    if base is None or target is None:
        raise ResourceNotFound("One or both pipeline versions were not found.")
    changed_paths = _definition_changed_paths(base.definition, target.definition)
    return {
        "data": {
            "base_version_id": str(base.id),
            "base_version_number": base.version_number,
            "target_version_id": str(target.id),
            "target_version_number": target.version_number,
            "identical": not changed_paths,
            "changed_paths": changed_paths,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions/{version_id}")
async def get_version(
    workspace_id: UUID,
    pipeline_id: UUID,
    version_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await PipelineRepository(session).get_version(workspace_id, pipeline_id, version_id)
    if row is None:
        raise ResourceNotFound("The requested pipeline version was not found.")
    return {
        "data": PipelineVersionResponse.model_validate(row).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/validate")
async def validate_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await PipelineRepository(session).get(workspace_id, pipeline_id)
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    if pipeline.current_version_id is None:
        result: dict[str, object] = {
            "valid": False,
            "errors": [{"code": "version_required", "message": "Create a pipeline version first."}],
            "warnings": [],
            "execution_order": [],
        }
    else:
        version = await PipelineRepository(session).get_version(
            workspace_id, pipeline_id, pipeline.current_version_id
        )
        if version is None:
            raise ResourceNotFound("The current pipeline version was not found.")
        result = await _validate_resources(session, workspace_id, version.definition)
    return {
        "data": result,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/publish")
async def publish_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.publish")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status == "archived":
        raise ConflictError("An archived pipeline cannot be published.")
    if pipeline.current_version_id is None:
        raise ConflictError("Create a pipeline version before publishing.")
    draft = await session.scalar(
        select(PipelineDraft).where(
            PipelineDraft.workspace_id == workspace_id,
            PipelineDraft.pipeline_id == pipeline_id,
        )
    )
    if draft is not None:
        raise ConflictError("Save the current draft as a version before publishing.")
    version = await PipelineRepository(session).get_version(
        workspace_id, pipeline_id, pipeline.current_version_id
    )
    if version is None:
        raise ResourceNotFound("The current pipeline version was not found.")
    validation = await _validate_resources(session, workspace_id, version.definition)
    if validation["valid"] is not True:
        raise ConflictError(
            "Pipeline validation failed; resolve validation errors before publishing."
        )
    now = datetime.now(UTC)
    version.published_at = version.published_at or now
    pipeline.published_version_id = version.id
    pipeline.status = "published"
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_type="user",
            action="pipeline.published",
            resource_type="pipeline",
            resource_id=pipeline.id,
            outcome="success",
            request_id=getattr(request.state, "correlation_id", "unknown"),
            change_summary=f"Published pipeline version {version.version_number}",
            metadata={"version_id": str(version.id)},
            created_at=now,
        )
    )
    await session.commit()
    await session.refresh(pipeline)
    return {
        "data": {
            "pipeline": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
            "version": PipelineVersionResponse.model_validate(version).model_dump(mode="json"),
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/pause")
async def pause_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status == "paused":
        return {
            "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
            "meta": {"request_id": context.correlation_id},
        }
    if pipeline.status != "published" or pipeline.published_version_id is None:
        raise ConflictError("Only a published pipeline can be paused.")
    pipeline.status = "paused"
    _record_lifecycle_audit(
        session, request, context, pipeline, "pipeline.paused", "Pipeline paused"
    )
    await session.commit()
    await session.refresh(pipeline)
    return {
        "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/resume")
async def resume_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status != "paused" or await _load_published_version(session, pipeline) is None:
        raise ConflictError("Only a paused published pipeline can be resumed.")
    pipeline.status = "published"
    _record_lifecycle_audit(
        session, request, context, pipeline, "pipeline.resumed", "Pipeline resumed"
    )
    await session.commit()
    await session.refresh(pipeline)
    return {
        "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/archive")
async def archive_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status == "archived":
        return {
            "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
            "meta": {"request_id": context.correlation_id},
        }
    schedules = (
        await session.scalars(
            select(PipelineSchedule)
            .where(
                PipelineSchedule.workspace_id == workspace_id,
                PipelineSchedule.pipeline_id == pipeline_id,
            )
            .with_for_update()
        )
    ).all()
    pipeline.status = "archived"
    for schedule in schedules:
        schedule.enabled = False
        schedule.next_run_at = None
        pending = (
            await session.scalars(
                select(PipelineScheduleOccurrence)
                .where(
                    PipelineScheduleOccurrence.schedule_id == schedule.id,
                    PipelineScheduleOccurrence.status == "queued",
                    PipelineScheduleOccurrence.pipeline_run_id.is_(None),
                )
                .with_for_update()
            )
        ).all()
        for occurrence in pending:
            occurrence.status = "skipped"
            occurrence.detail = "Skipped because the pipeline was archived."
        schedule.skipped_occurrences += len(pending)
    _record_lifecycle_audit(
        session, request, context, pipeline, "pipeline.archived", "Pipeline archived"
    )
    await session.commit()
    await session.refresh(pipeline)
    return {
        "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/restore")
async def restore_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status != "archived":
        raise ConflictError("Only an archived pipeline can be restored.")
    if pipeline.published_version_id is not None:
        if await _load_published_version(session, pipeline) is None:
            raise ConflictError("The pipeline's published version is unavailable.")
        pipeline.status = "published"
    else:
        pipeline.status = "draft"
    _record_lifecycle_audit(
        session, request, context, pipeline, "pipeline.restored", "Pipeline restored"
    )
    await session.commit()
    await session.refresh(pipeline)
    return {
        "data": PipelineResponse.model_validate(pipeline).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/duplicate", status_code=201)
async def duplicate_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: PipelineCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.create")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    source = await PipelineRepository(session).get(workspace_id, pipeline_id)
    if source is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    existing = await session.scalar(
        select(Pipeline).where(
            Pipeline.workspace_id == workspace_id,
            Pipeline.name == payload.name,
            Pipeline.deleted_at.is_(None),
        )
    )
    if existing is not None:
        raise ConflictError("A pipeline with this name already exists.")
    duplicate = Pipeline(
        workspace_id=workspace_id,
        name=payload.name,
        description=payload.description,
        status="draft",
        created_by=context.membership.user_id if context.membership else None,
    )
    session.add(duplicate)
    await session.flush()
    if source.current_version_id is not None:
        source_version = await PipelineRepository(session).get_version(
            workspace_id, pipeline_id, source.current_version_id
        )
        if source_version is None:
            raise ResourceNotFound("The source pipeline version was not found.")
        copied = PipelineVersion(
            workspace_id=workspace_id,
            pipeline_id=duplicate.id,
            version_number=1,
            definition=source_version.definition,
            configuration_hash=source_version.configuration_hash,
            change_description=f"Duplicated from pipeline {source.name}"[:1000],
            created_by=context.membership.user_id if context.membership else None,
        )
        session.add(copied)
        await session.flush()
        duplicate.current_version_id = copied.id
    _record_lifecycle_audit(
        session,
        request,
        context,
        duplicate,
        "pipeline.duplicated",
        f"Duplicated from pipeline {source.id}",
    )
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise ConflictError("A pipeline with this name already exists.") from exc
    await session.refresh(duplicate)
    return {
        "data": PipelineResponse.model_validate(duplicate).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post(
    "/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions/{version_id}/restore",
    status_code=201,
)
async def restore_pipeline_version(
    workspace_id: UUID,
    pipeline_id: UUID,
    version_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await _load_locked_pipeline(session, workspace_id, pipeline_id)
    if pipeline.status == "archived":
        raise ConflictError("An archived pipeline cannot be edited.")
    source_version = await PipelineRepository(session).get_version(
        workspace_id, pipeline_id, version_id
    )
    if source_version is None:
        raise ResourceNotFound("The requested pipeline version was not found.")
    number = await PipelineRepository(session).next_version_number(pipeline_id)
    restored = PipelineVersion(
        workspace_id=workspace_id,
        pipeline_id=pipeline_id,
        version_number=number,
        definition=source_version.definition,
        configuration_hash=source_version.configuration_hash,
        change_description=f"Restored from version {source_version.version_number}",
        created_by=context.membership.user_id if context.membership else None,
    )
    session.add(restored)
    await session.flush()
    pipeline.current_version_id = restored.id
    _record_lifecycle_audit(
        session,
        request,
        context,
        pipeline,
        "pipeline.version_restored",
        f"Restored version {source_version.version_number} as draft version {number}",
    )
    session.add(
        OutboxEvent(
            workspace_id=workspace_id,
            event_type="pipeline.version_created",
            aggregate_type="pipeline_version",
            aggregate_id=restored.id,
            payload={"pipeline_id": str(pipeline_id), "version_number": number},
            status="pending",
            attempt_count=0,
            available_at=datetime.now(UTC),
        )
    )
    await session.commit()
    await session.refresh(restored)
    return {
        "data": PipelineVersionResponse.model_validate(restored).model_dump(mode="json"),
        "meta": {"request_id": context.correlation_id},
    }


@router.post("/workspaces/{workspace_id}/pipelines/{pipeline_id}/run", status_code=202)
async def run_pipeline(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: PipelineRunCreate,
    request: Request,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=255),
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.execute")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await session.scalar(
        select(Pipeline)
        .where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
        .with_for_update()
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    if pipeline.status != "published" or pipeline.published_version_id is None:
        raise ConflictError("Only a published pipeline can be executed.")
    version = await PipelineRepository(session).get_version(
        workspace_id, pipeline_id, pipeline.published_version_id
    )
    if version is None or version.published_at is None:
        raise ConflictError("The published pipeline version is unavailable.")
    validation = await _validate_resources(session, workspace_id, version.definition)
    if validation["valid"] is not True:
        raise ConflictError("Pipeline validation failed; execution was not submitted.")
    existing = await session.scalar(
        select(PipelineRun).where(
            PipelineRun.workspace_id == workspace_id,
            PipelineRun.idempotency_key == idempotency_key,
        )
    )
    if existing is not None:
        if existing.pipeline_id != pipeline_id:
            raise ConflictError("The idempotency key was already used for another pipeline.")
        return {
            "data": {
                "id": str(existing.id),
                "status": existing.status,
                "pipeline_version_id": str(existing.pipeline_version_id),
            },
            "meta": {"request_id": context.correlation_id},
        }

    run = PipelineRun(
        workspace_id=workspace_id,
        pipeline_id=pipeline_id,
        pipeline_version_id=version.id,
        trigger_type="manual",
        initiated_by=context.membership.user_id if context.membership else None,
        correlation_id=context.correlation_id,
        execution_parameters=payload.parameters,
        status="queued",
        idempotency_key=idempotency_key,
        timeout_seconds=payload.timeout_seconds,
        max_attempts=payload.max_attempts,
        metadata_={},
    )
    session.add(run)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        existing = await session.scalar(
            select(PipelineRun).where(
                PipelineRun.workspace_id == workspace_id,
                PipelineRun.idempotency_key == idempotency_key,
            )
        )
        if existing is None:
            raise ConflictError("Pipeline execution could not be submitted.") from exc
        if existing.pipeline_id != pipeline_id:
            raise ConflictError(
                "The idempotency key was already used for another pipeline."
            ) from exc
        return {
            "data": {"id": str(existing.id), "status": existing.status},
            "meta": {"request_id": context.correlation_id},
        }
    await session.refresh(run)
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="pipeline.run_submitted",
            resource_type="pipeline_run",
            resource_id=run.id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary="Manual pipeline execution submitted",
            metadata={"pipeline_id": str(pipeline_id), "version_id": str(version.id)},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    try:
        from ....tasks.orchestration import execute_pipeline_run_task

        await asyncio.to_thread(
            execute_pipeline_run_task.apply_async,  # pyright: ignore[reportFunctionMemberAccess]
            args=[str(run.id)],
            task_id=str(run.id),
        )
    except OperationalError as exc:
        run.status = "failed"
        run.error_code = "ORCHESTRATION_QUEUE_UNAVAILABLE"
        run.error_summary = "The orchestration queue did not accept the execution."
        run.completed_at = datetime.now(UTC)
        await session.commit()
        raise ConflictError(
            "The execution was recorded but the orchestration queue is unavailable."
        ) from exc
    return {
        "data": {
            "id": str(run.id),
            "status": run.status,
            "pipeline_version_id": str(version.id),
            "queued_at": run.created_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/workspaces/{workspace_id}/task-types")
async def list_task_types(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
) -> dict[str, object]:
    return {
        "data": [
            {
                "key": task.key,
                "label": task.label,
                "category": task.category,
                "description": task.description,
                "required_config": sorted(task.required_config),
            }
            for task in TASK_TYPES.values()
            if task.available
        ],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


def _contains_sensitive_value(value: object) -> bool:
    if isinstance(value, Mapping):
        mapping = cast(Mapping[str, object], value)
        return any(
            any(part in key.lower() for part in ("password", "secret", "token", "api_key"))
            or _contains_sensitive_value(item)
            for key, item in mapping.items()
        )
    if isinstance(value, list):
        return any(_contains_sensitive_value(item) for item in cast(list[object], value))
    return False
