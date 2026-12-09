from datetime import UTC, datetime
from typing import Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ResourceNotFound
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.catalog import DatasetFieldClassification, GlossaryTerm
from ....models.dataset import Dataset
from ....processing.profiling import suggest_classification

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["data-catalog"])
Classification = Literal["public", "internal", "confidential", "restricted"]


class FieldClassificationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_name: str = Field(min_length=1, max_length=255)
    classification: Classification

    @field_validator("field_name", mode="before")
    @classmethod
    def normalize_field_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class GlossaryTermCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    term: str = Field(min_length=1, max_length=255)
    definition: str = Field(min_length=1, max_length=4000)
    dataset_id: UUID | None = None
    field_name: str | None = Field(default=None, max_length=255)

    @field_validator("term", "definition", "field_name", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value


class GlossaryTermUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    term: str | None = Field(default=None, min_length=1, max_length=255)
    definition: str | None = Field(default=None, min_length=1, max_length=4000)
    dataset_id: UUID | None = None
    field_name: str | None = Field(default=None, max_length=255)

    @field_validator("term", "definition", "field_name", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value


def _schema_field_names(dataset: Dataset) -> set[str]:
    properties = dataset.schema_definition.get("properties")
    if not isinstance(properties, dict):
        return set()
    object_properties = cast(dict[object, object], properties)
    return {name for name in object_properties if isinstance(name, str)}


async def _get_dataset(session: AsyncSession, workspace_id: UUID, dataset_id: UUID) -> Dataset:
    dataset = await session.scalar(
        select(Dataset).where(
            Dataset.id == dataset_id,
            Dataset.workspace_id == workspace_id,
        )
    )
    if dataset is None:
        raise ResourceNotFound("The requested dataset was not found.")
    return dataset


def _audit(
    workspace_id: UUID,
    context: WorkspaceContext,
    request: Request,
    action: str,
    resource_type: str,
    resource_id: UUID,
    fields: list[str],
) -> AuditLog:
    return AuditLog(
        workspace_id=workspace_id,
        actor_id=context.membership.user_id if context.membership else None,
        actor_type=context.principal.principal_type,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome="success",
        request_id=context.correlation_id or getattr(request.state, "correlation_id", None),
        change_summary=f"Changed catalog fields: {', '.join(sorted(fields))}",
        metadata_={"fields": sorted(fields)},
        created_at=datetime.now(UTC),
    )


@router.get(
    "/datasets/{dataset_id}/classifications",
)
async def list_field_classifications(
    workspace_id: UUID,
    dataset_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await _get_dataset(session, workspace_id, dataset_id)
    rows = list(
        (
            await session.execute(
                select(DatasetFieldClassification).where(
                    DatasetFieldClassification.workspace_id == workspace_id,
                    DatasetFieldClassification.dataset_id == dataset_id,
                )
            )
        ).scalars()
    )
    reviewed = {row.field_name: row for row in rows}
    field_names = _schema_field_names(dataset) | set(reviewed)
    fields: list[dict[str, object]] = []
    for field_name in sorted(field_names):
        row = reviewed.get(field_name)
        suggestion, reason = suggest_classification(field_name)
        fields.append(
            {
                "field_name": field_name,
                "classification": row.classification if row else None,
                "suggested_classification": suggestion,
                "suggestion_reason": reason,
                "reviewed": row is not None,
                "reviewed_at": row.reviewed_at.isoformat() if row else None,
            }
        )
    return {
        "data": fields,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.put("/datasets/{dataset_id}/classifications")
async def update_field_classification(
    workspace_id: UUID,
    dataset_id: UUID,
    payload: FieldClassificationUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    field_name = payload.field_name
    dataset = await _get_dataset(session, workspace_id, dataset_id)
    if field_name not in _schema_field_names(dataset):
        raise HTTPException(status_code=422, detail="Field is not present in the dataset schema.")

    row = await session.scalar(
        select(DatasetFieldClassification).where(
            DatasetFieldClassification.workspace_id == workspace_id,
            DatasetFieldClassification.dataset_id == dataset_id,
            DatasetFieldClassification.field_name == field_name,
        )
    )
    now = datetime.now(UTC)
    if row is None:
        row = DatasetFieldClassification(
            workspace_id=workspace_id,
            dataset_id=dataset_id,
            field_name=field_name,
            classification=payload.classification,
            reviewed_by=context.membership.user_id if context.membership else None,
            reviewed_at=now,
        )
        session.add(row)
    else:
        row.classification = payload.classification
        row.reviewed_by = context.membership.user_id if context.membership else None
        row.reviewed_at = now

    try:
        await session.flush()
        session.add(
            _audit(
                workspace_id,
                context,
                request,
                "dataset.field_classification_reviewed",
                "dataset_field_classification",
                row.id,
                ["classification", "field_name"],
            )
        )
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="Field classification could not be saved.",
        ) from error
    return {
        "data": {
            "field_name": field_name,
            "classification": row.classification,
            "suggested_classification": suggest_classification(field_name)[0],
            "reviewed": True,
            "reviewed_at": row.reviewed_at.isoformat(),
        },
        "meta": {"request_id": context.correlation_id},
    }


def _glossary_document(row: GlossaryTerm) -> dict[str, object]:
    return {
        "id": str(row.id),
        "workspace_id": str(row.workspace_id),
        "term": row.term,
        "definition": row.definition,
        "dataset_id": str(row.dataset_id) if row.dataset_id else None,
        "field_name": row.field_name,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }


async def _validate_glossary_link(
    session: AsyncSession,
    workspace_id: UUID,
    dataset_id: UUID | None,
    field_name: str | None,
) -> None:
    if dataset_id is None:
        if field_name is not None:
            raise HTTPException(
                status_code=422,
                detail="A field link requires a dataset link.",
            )
        return
    dataset = await _get_dataset(session, workspace_id, dataset_id)
    if field_name is not None and field_name not in _schema_field_names(dataset):
        raise HTTPException(
            status_code=422,
            detail="Field is not present in the dataset schema.",
        )


@router.get("/glossary-terms")
async def list_glossary_terms(
    workspace_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    search: str | None = Query(default=None, max_length=255),
    dataset_id: UUID | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    statement = select(GlossaryTerm).where(GlossaryTerm.workspace_id == workspace_id)
    count_statement = (
        select(func.count())
        .select_from(GlossaryTerm)
        .where(GlossaryTerm.workspace_id == workspace_id)
    )
    if search:
        search_query = func.plainto_tsquery("simple", search)
        search_filter = GlossaryTerm.search_vector.op("@@")(search_query)
        statement = statement.where(search_filter)
        count_statement = count_statement.where(search_filter)
    if dataset_id:
        dataset_filter = GlossaryTerm.dataset_id == dataset_id
        statement = statement.where(dataset_filter)
        count_statement = count_statement.where(dataset_filter)
    rows = list(
        (
            await session.execute(
                statement.order_by(GlossaryTerm.term_key)
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).scalars()
    )
    total = int((await session.execute(count_statement)).scalar_one())
    return {
        "data": [_glossary_document(row) for row in rows],
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total,
            "total_pages": (total + page_size - 1) // page_size,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post("/glossary-terms", status_code=201)
async def create_glossary_term(
    workspace_id: UUID,
    payload: GlossaryTermCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _validate_glossary_link(session, workspace_id, payload.dataset_id, payload.field_name)
    row = GlossaryTerm(
        workspace_id=workspace_id,
        term=payload.term,
        term_key=payload.term.casefold(),
        definition=payload.definition,
        dataset_id=payload.dataset_id,
        field_name=payload.field_name,
    )
    session.add(row)
    try:
        await session.flush()
        session.add(
            _audit(
                workspace_id,
                context,
                request,
                "catalog.glossary_term_created",
                "glossary_term",
                row.id,
                ["term", "definition", "dataset_id", "field_name"],
            )
        )
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Glossary term already exists.") from error
    return {
        "data": _glossary_document(row),
        "meta": {"request_id": context.correlation_id},
    }


@router.patch("/glossary-terms/{term_id}")
async def update_glossary_term(
    workspace_id: UUID,
    term_id: UUID,
    payload: GlossaryTermUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="At least one glossary field is required.")
    row = await session.scalar(
        select(GlossaryTerm).where(
            GlossaryTerm.id == term_id,
            GlossaryTerm.workspace_id == workspace_id,
        )
    )
    if row is None:
        raise ResourceNotFound("The requested glossary term was not found.")
    dataset_id = changes.get("dataset_id", row.dataset_id)
    field_name = changes.get("field_name", row.field_name)
    if "dataset_id" in changes and dataset_id is None and "field_name" not in changes:
        field_name = None
        changes["field_name"] = None
    await _validate_glossary_link(session, workspace_id, dataset_id, field_name)
    if "term" in changes:
        if changes["term"] is None:
            raise HTTPException(status_code=422, detail="Term cannot be empty.")
        row.term = changes["term"]
        row.term_key = row.term.casefold()
    if "definition" in changes:
        if changes["definition"] is None:
            raise HTTPException(status_code=422, detail="Definition cannot be empty.")
        row.definition = changes["definition"]
    if "dataset_id" in changes:
        row.dataset_id = changes["dataset_id"]
    if "field_name" in changes:
        row.field_name = changes["field_name"]
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "catalog.glossary_term_updated",
            "glossary_term",
            row.id,
            sorted(changes),
        )
    )
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Glossary term already exists.") from error
    return {
        "data": _glossary_document(row),
        "meta": {"request_id": context.correlation_id},
    }


@router.delete("/glossary-terms/{term_id}", status_code=204)
async def delete_glossary_term(
    workspace_id: UUID,
    term_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    row = await session.scalar(
        select(GlossaryTerm).where(
            GlossaryTerm.id == term_id,
            GlossaryTerm.workspace_id == workspace_id,
        )
    )
    if row is None:
        raise ResourceNotFound("The requested glossary term was not found.")
    session.add(
        _audit(
            workspace_id,
            context,
            request,
            "catalog.glossary_term_deleted",
            "glossary_term",
            row.id,
            ["glossary_term"],
        )
    )
    await session.delete(row)
    await session.commit()
