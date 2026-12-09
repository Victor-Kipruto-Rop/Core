from datetime import UTC, datetime
from typing import Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ResourceNotFound
from ....core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.connector import DataSource
from ....models.dataset import Dataset, DatasetVersion
from ....models.pipeline import Pipeline, PipelineRun
from ....models.processing import ProcessingRun

router = APIRouter(tags=["datasets"])


class DatasetCatalogUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: str | None = Field(default=None, max_length=1000)
    business_domain: str | None = Field(default=None, max_length=255)
    catalog_tags: list[str] | None = Field(default=None, max_length=50)
    classification: Literal["public", "internal", "confidential", "restricted"] | None = None

    @field_validator("description", "business_domain", mode="before")
    @classmethod
    def normalize_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("catalog_tags")
    @classmethod
    def normalize_catalog_tags(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        normalized: list[str] = []
        seen: set[str] = set()
        for tag in value:
            cleaned = tag.strip().casefold()
            if not cleaned or len(cleaned) > 64:
                raise ValueError("Catalog tags must contain 1 to 64 characters.")
            if cleaned not in seen:
                normalized.append(cleaned)
                seen.add(cleaned)
        if len(normalized) > 50:
            raise ValueError("A dataset may have at most 50 catalog tags.")
        return normalized


def _dataset_document(row: Dataset) -> dict[str, object]:
    return {
        "id": str(row.id),
        "workspace_id": str(row.workspace_id),
        "name": row.name,
        "description": row.description,
        "business_domain": row.business_domain,
        "catalog_tags": row.catalog_tags,
        "dataset_type": row.dataset_type,
        "storage_layer": row.storage_layer,
        "data_source_id": str(row.data_source_id) if row.data_source_id else None,
        "schema_definition": row.schema_definition,
        "record_count": row.record_count,
        "size_bytes": row.size_bytes,
        "classification": row.classification,
        "status": row.status,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }


@router.get("/workspaces/{workspace_id}/datasets")
async def list_datasets(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    business_domain: str | None = Query(default=None, max_length=255),
    classification: str | None = Query(default=None, max_length=32),
    status: str | None = Query(default=None, max_length=32),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    statement = select(Dataset).where(Dataset.workspace_id == workspace_id)
    count_statement = (
        select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace_id)
    )
    search_vector = Dataset.catalog_search_vector
    search_query = func.plainto_tsquery("simple", search or "")
    if search:
        search_filter = search_vector.op("@@")(search_query)
        statement = statement.where(search_filter)
        count_statement = count_statement.where(search_filter)
    if business_domain:
        domain_filter = Dataset.business_domain == business_domain
        statement = statement.where(domain_filter)
        count_statement = count_statement.where(domain_filter)
    if classification:
        classification_filter = Dataset.classification == classification
        statement = statement.where(classification_filter)
        count_statement = count_statement.where(classification_filter)
    if status:
        status_filter = Dataset.status == status
        statement = statement.where(status_filter)
        count_statement = count_statement.where(status_filter)
    if search:
        statement = statement.order_by(
            func.ts_rank(search_vector, search_query).desc(),
            Dataset.created_at.desc(),
        )
    else:
        statement = statement.order_by(Dataset.created_at.desc())
    rows = list(
        (await session.execute(statement.offset((page - 1) * page_size).limit(page_size))).scalars()
    )
    total = int((await session.execute(count_statement)).scalar_one())
    data = [_dataset_document(row) for row in rows]
    return {
        "data": data,
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/datasets/{dataset_id}")
async def get_dataset(
    workspace_id: UUID,
    dataset_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    row = await session.scalar(
        select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == workspace_id)
    )
    if row is None:
        raise ResourceNotFound("The requested dataset was not found.")
    return {
        "data": _dataset_document(row),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.patch("/workspaces/{workspace_id}/datasets/{dataset_id}/catalog")
async def update_dataset_catalog(
    workspace_id: UUID,
    dataset_id: UUID,
    payload: DatasetCatalogUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="At least one catalog field is required.")
    if "classification" in changes and changes["classification"] is None:
        raise HTTPException(status_code=422, detail="Classification cannot be cleared.")

    row = await session.scalar(
        select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == workspace_id)
    )
    if row is None:
        raise ResourceNotFound("The requested dataset was not found.")

    for field, value in changes.items():
        if field == "catalog_tags":
            setattr(row, field, value or [])
        else:
            setattr(row, field, value)
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="dataset.catalog_metadata_updated",
            resource_type="dataset",
            resource_id=row.id,
            outcome="success",
            request_id=context.correlation_id or getattr(request.state, "correlation_id", None),
            change_summary=f"Updated catalog fields: {', '.join(sorted(changes))}",
            metadata_={"fields": sorted(changes)},
            created_at=datetime.now(UTC),
        )
    )
    await session.commit()
    return {
        "data": _dataset_document(row),
        "meta": {"request_id": context.correlation_id},
    }


@router.get("/workspaces/{workspace_id}/datasets/{dataset_id}/versions")
async def list_dataset_versions(
    workspace_id: UUID,
    dataset_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await session.scalar(
        select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == workspace_id)
    )
    if dataset is None:
        raise ResourceNotFound("The requested dataset was not found.")
    rows = list(
        (
            await session.execute(
                select(DatasetVersion)
                .where(
                    DatasetVersion.dataset_id == dataset_id,
                    DatasetVersion.workspace_id == workspace_id,
                )
                .order_by(DatasetVersion.version_number.desc())
            )
        ).scalars()
    )
    data = [
        {
            "id": str(row.id),
            "workspace_id": str(row.workspace_id),
            "dataset_id": str(row.dataset_id),
            "version_number": row.version_number,
            "pipeline_run_id": str(row.pipeline_run_id) if row.pipeline_run_id else None,
            "schema_definition": row.schema_definition,
            "profile_summary": (
                row.profile_summary if row.profile_summary.get("profile_version") == 1 else None
            ),
            "checksum": row.checksum,
            "record_count": row.record_count,
            "size_bytes": row.size_bytes,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/workspaces/{workspace_id}/datasets/{dataset_id}/lineage")
async def get_dataset_lineage(
    workspace_id: UUID,
    dataset_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await session.scalar(
        select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == workspace_id)
    )
    if dataset is None:
        raise ResourceNotFound("The requested dataset was not found.")

    nodes: list[dict[str, object]] = [
        {"id": str(dataset.id), "type": "dataset", "label": dataset.name}
    ]
    edges: list[dict[str, str]] = []

    if dataset.data_source_id is not None:
        source = await session.scalar(
            select(DataSource).where(
                DataSource.id == dataset.data_source_id,
                DataSource.workspace_id == workspace_id,
            )
        )
        if source is not None:
            nodes.append({"id": str(source.id), "type": "data_source", "label": source.name})
            edges.append(
                {
                    "source": str(source.id),
                    "target": str(dataset.id),
                    "type": "source",
                }
            )

    processing_rows = list(
        (
            await session.execute(
                select(ProcessingRun)
                .where(
                    ProcessingRun.workspace_id == workspace_id,
                    ProcessingRun.dataset_id == dataset_id,
                    ProcessingRun.status == "completed",
                )
                .order_by(ProcessingRun.created_at.desc())
                .limit(101)
            )
        ).scalars()
    )
    version_rows = list(
        (
            await session.execute(
                select(
                    DatasetVersion,
                    PipelineRun.id,
                    PipelineRun.status,
                    Pipeline.name,
                )
                .outerjoin(
                    PipelineRun,
                    and_(
                        PipelineRun.id == DatasetVersion.pipeline_run_id,
                        PipelineRun.workspace_id == workspace_id,
                    ),
                )
                .outerjoin(
                    Pipeline,
                    and_(
                        Pipeline.id == PipelineRun.pipeline_id,
                        Pipeline.workspace_id == workspace_id,
                    ),
                )
                .where(
                    DatasetVersion.workspace_id == workspace_id,
                    DatasetVersion.dataset_id == dataset_id,
                )
                .order_by(DatasetVersion.version_number.desc())
                .limit(101)
            )
        ).all()
    )

    truncated = len(processing_rows) > 100 or len(version_rows) > 100
    processing_rows = processing_rows[:100]
    version_rows = version_rows[:100]
    processing_by_output = {
        row.output_uri: row for row in processing_rows if row.output_uri is not None
    }

    for row in processing_rows:
        nodes.append(
            {
                "id": str(row.id),
                "type": "processing_run",
                "label": row.name,
                "status": row.status,
                "record_count": row.valid_record_count,
                "completed_at": row.completed_at.isoformat() if row.completed_at else None,
            }
        )

    pipeline_nodes: set[str] = set()
    column_lineage_runs: set[str] = set()
    for version, pipeline_run_id, pipeline_run_status, pipeline_name in version_rows:
        nodes.append(
            {
                "id": str(version.id),
                "type": "dataset_version",
                "label": f"Version {version.version_number}",
                "version_number": version.version_number,
                "created_at": version.created_at.isoformat(),
                "publication_status": version.publication_status,
            }
        )
        edges.append(
            {
                "source": str(version.id),
                "target": str(dataset.id),
                "type": "version_of",
            }
        )
        if version.manifest_reference is not None:
            manifest_node_id = f"{version.id}:manifest"
            nodes.append(
                {
                    "id": manifest_node_id,
                    "type": "dataset_manifest",
                    "label": "Version manifest",
                }
            )
            edges.append(
                {
                    "source": str(version.id),
                    "target": manifest_node_id,
                    "type": "has_manifest",
                }
            )

        processing_run = (
            processing_by_output.get(version.storage_uri)
            if version.storage_uri is not None
            else None
        )
        if processing_run is not None:
            edges.append(
                {
                    "source": str(processing_run.id),
                    "target": str(version.id),
                    "type": "produced",
                }
            )
            processing_run_id = str(processing_run.id)
            if processing_run_id not in column_lineage_runs:
                contract = processing_run.transform_contract
                operations = contract.get("operations")
                if isinstance(operations, list):
                    typed_operations = cast(list[object], operations)
                    for raw_operation in typed_operations:
                        if not isinstance(raw_operation, dict):
                            continue
                        operation = cast(dict[object, object], raw_operation)
                        operation_name = operation.get("op")
                        if operation_name == "rename":
                            source_field = operation.get("from")
                            target_field = operation.get("to")
                        elif operation_name == "cast":
                            source_field = operation.get("column")
                            target_field = source_field
                        else:
                            continue
                        if not isinstance(source_field, str) or not isinstance(target_field, str):
                            continue
                        source_column_id = f"{processing_run_id}:input:{source_field}"
                        target_column_id = f"{processing_run_id}:output:{target_field}"
                        nodes.extend(
                            [
                                {
                                    "id": source_column_id,
                                    "type": "dataset_column",
                                    "label": source_field,
                                },
                                {
                                    "id": target_column_id,
                                    "type": "dataset_column",
                                    "label": target_field,
                                },
                            ]
                        )
                        edges.extend(
                            [
                                {
                                    "source": source_column_id,
                                    "target": processing_run_id,
                                    "type": "input_column",
                                },
                                {
                                    "source": processing_run_id,
                                    "target": target_column_id,
                                    "type": "output_column",
                                },
                            ]
                        )
                column_lineage_runs.add(processing_run_id)

        if pipeline_run_id is not None:
            pipeline_run_node_id = str(pipeline_run_id)
            if pipeline_run_node_id not in pipeline_nodes:
                nodes.append(
                    {
                        "id": pipeline_run_node_id,
                        "type": "pipeline_run",
                        "label": pipeline_name or "Pipeline run",
                        "status": pipeline_run_status,
                    }
                )
                pipeline_nodes.add(pipeline_run_node_id)
            edges.append(
                {
                    "source": pipeline_run_node_id,
                    "target": str(version.id),
                    "type": "produced",
                }
            )

    return {
        "data": {
            "nodes": nodes,
            "edges": edges,
            "truncated": truncated,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
