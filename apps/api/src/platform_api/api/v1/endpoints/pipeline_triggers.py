from re import compile as compile_regex
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ConflictError, ResourceNotFound
from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.connector import DataSource
from ....models.pipeline import (
    Pipeline,
    PipelineEventSubscription,
)

router = APIRouter(tags=["pipeline-triggers"])
EVENT_TYPE_PATTERN = compile_regex(r"[a-z][a-z0-9._-]{0,99}\Z")


class SubscriptionCreate(BaseModel):
    event_type: str = Field(min_length=1, max_length=100)
    source_id: UUID | None = None
    enabled: bool = True
    event_filter: dict[str, object] = Field(default_factory=dict)


class SubscriptionUpdate(BaseModel):
    enabled: bool | None = None
    event_filter: dict[str, object] | None = None


def _validate_event_type(value: str) -> str:
    if EVENT_TYPE_PATTERN.fullmatch(value) is None:
        raise ValueError("Event type must be a lowercase dotted or underscore identifier.")
    return value


def _subscription_document(subscription: PipelineEventSubscription) -> dict[str, object]:
    return {
        "id": str(subscription.id),
        "pipeline_id": str(subscription.pipeline_id),
        "event_type": subscription.event_type,
        "source_id": str(subscription.source_id) if subscription.source_id else None,
        "enabled": subscription.enabled,
        "filter": subscription.filter_,
        "created_at": subscription.created_at.isoformat(),
        "updated_at": subscription.updated_at.isoformat(),
    }


@router.get("/workspaces/{workspace_id}/pipelines/{pipeline_id}/subscriptions")
async def list_subscriptions(
    workspace_id: UUID,
    pipeline_id: UUID,
    request: Request,
    _context: WorkspaceContext = Depends(require_workspace_permission("pipelines.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    pipeline = await session.scalar(
        select(Pipeline).where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    subscriptions = (
        await session.scalars(
            select(PipelineEventSubscription)
            .where(
                PipelineEventSubscription.workspace_id == workspace_id,
                PipelineEventSubscription.pipeline_id == pipeline_id,
            )
            .order_by(PipelineEventSubscription.created_at)
        )
    ).all()
    return {
        "data": [_subscription_document(item) for item in subscriptions],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.post(
    "/workspaces/{workspace_id}/pipelines/{pipeline_id}/subscriptions",
    status_code=201,
)
async def create_subscription(
    workspace_id: UUID,
    pipeline_id: UUID,
    payload: SubscriptionCreate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    try:
        event_type = _validate_event_type(payload.event_type)
    except ValueError as exc:
        raise ConflictError(str(exc)) from exc
    pipeline = await session.scalar(
        select(Pipeline).where(
            Pipeline.id == pipeline_id,
            Pipeline.workspace_id == workspace_id,
            Pipeline.deleted_at.is_(None),
        )
    )
    if pipeline is None:
        raise ResourceNotFound("The requested pipeline was not found.")
    if payload.source_id is not None:
        source = await session.scalar(
            select(DataSource).where(
                DataSource.id == payload.source_id,
                DataSource.workspace_id == workspace_id,
            )
        )
        if source is None:
            raise ResourceNotFound("The requested data source was not found.")
    existing = await session.scalar(
        select(PipelineEventSubscription).where(
            PipelineEventSubscription.workspace_id == workspace_id,
            PipelineEventSubscription.pipeline_id == pipeline_id,
            PipelineEventSubscription.event_type == event_type,
        )
    )
    if existing is not None:
        raise ConflictError("This pipeline already subscribes to the event type.")
    subscription = PipelineEventSubscription(
        workspace_id=workspace_id,
        pipeline_id=pipeline_id,
        event_type=event_type,
        source_id=payload.source_id,
        enabled=payload.enabled,
        filter_=payload.event_filter,
    )
    session.add(subscription)
    await session.commit()
    await session.refresh(subscription)
    return {
        "data": _subscription_document(subscription),
        "meta": {"request_id": context.correlation_id},
    }


@router.patch(
    "/workspaces/{workspace_id}/pipelines/{pipeline_id}/subscriptions/{subscription_id}",
)
async def update_subscription(
    workspace_id: UUID,
    pipeline_id: UUID,
    subscription_id: UUID,
    payload: SubscriptionUpdate,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    subscription = await session.scalar(
        select(PipelineEventSubscription).where(
            PipelineEventSubscription.id == subscription_id,
            PipelineEventSubscription.workspace_id == workspace_id,
            PipelineEventSubscription.pipeline_id == pipeline_id,
        )
    )
    if subscription is None:
        raise ResourceNotFound("The requested event subscription was not found.")
    if payload.enabled is not None:
        subscription.enabled = payload.enabled
    if payload.event_filter is not None:
        subscription.filter_ = payload.event_filter
    await session.commit()
    await session.refresh(subscription)
    return {
        "data": _subscription_document(subscription),
        "meta": {"request_id": context.correlation_id},
    }


@router.delete(
    "/workspaces/{workspace_id}/pipelines/{pipeline_id}/subscriptions/{subscription_id}",
)
async def delete_subscription(
    workspace_id: UUID,
    pipeline_id: UUID,
    subscription_id: UUID,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("pipelines.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    subscription = await session.scalar(
        select(PipelineEventSubscription).where(
            PipelineEventSubscription.id == subscription_id,
            PipelineEventSubscription.workspace_id == workspace_id,
            PipelineEventSubscription.pipeline_id == pipeline_id,
        )
    )
    if subscription is None:
        raise ResourceNotFound("The requested event subscription was not found.")
    await session.delete(subscription)
    await session.commit()
    return {
        "data": {"deleted": True},
        "meta": {"request_id": context.correlation_id},
    }
