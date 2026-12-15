"""Workspace-scoped notification alert rules and lifecycle API."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.core import WorkspaceMembership
from ....models.notification import (
    NotificationAlert,
    NotificationAlertRule,
    NotificationAlertRuleEvaluation,
    NotificationEscalationPolicy,
)
from ....notifications.alert_rules import (
    WORKSPACE_METRICS,
    resolve_rule_alert,
    threshold_met,
    valid_metric_key,
    workspace_metric_value,
)

router = APIRouter(tags=["notification alerts"])
WorkspaceId = Annotated[UUID, Path()]
Session = Annotated[AsyncSession, Depends(get_db_session)]
ReadContext = Annotated[WorkspaceContext, Depends(require_workspace_permission("workspace.read"))]
ManageContext = Annotated[
    WorkspaceContext, Depends(require_workspace_permission("notifications.manage"))
]


class AlertRuleInput(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    metric_key: str = Field(min_length=3, max_length=120)
    operator: Literal["gt", "gte", "lt", "lte", "eq"]
    threshold: float = Field(allow_inf_nan=False)
    severity: Literal["informational", "warning", "error", "critical"] = "warning"
    evaluation_interval_seconds: int = Field(default=60, ge=15, le=3600)
    pending_seconds: int = Field(default=0, ge=0, le=86400)
    escalation_policy_id: UUID | None = None
    enabled: bool = True

    @field_validator("metric_key")
    @classmethod
    def check_metric_key(cls, value: str) -> str:
        if not valid_metric_key(value):
            raise ValueError("Metric is not available for workspace rules")
        return value


class AlertAssignment(BaseModel):
    user_id: UUID | None


class AlertSilence(BaseModel):
    until: datetime | None


def _rule_item(row: NotificationAlertRule) -> dict[str, object]:
    return {
        "id": str(row.id),
        "name": row.name,
        "description": row.description,
        "metric_key": row.metric_key,
        "operator": row.operator,
        "threshold": row.threshold,
        "severity": row.severity,
        "evaluation_interval_seconds": row.evaluation_interval_seconds,
        "pending_seconds": row.pending_seconds,
        "escalation_policy_id": str(row.escalation_policy_id) if row.escalation_policy_id else None,
        "enabled": row.enabled,
        "next_evaluation_at": row.next_evaluation_at.isoformat(),
    }


def _alert_item(row: NotificationAlert) -> dict[str, object]:
    return {
        "id": str(row.id),
        "rule_id": str(row.rule_id) if row.rule_id else None,
        "source": row.source,
        "alert_name": row.alert_name,
        "severity": row.severity,
        "status": row.status,
        "summary": row.summary,
        "description": row.description,
        "value": row.value,
        "assigned_to": str(row.assigned_to) if row.assigned_to else None,
        "started_at": row.started_at.isoformat(),
        "last_seen_at": row.last_seen_at.isoformat(),
        "acknowledged_at": row.acknowledged_at.isoformat() if row.acknowledged_at else None,
        "silenced_until": row.silenced_until.isoformat() if row.silenced_until else None,
        "escalation_level": row.escalation_level,
        "resolved_at": row.resolved_at.isoformat() if row.resolved_at else None,
    }


def _actor(context: WorkspaceContext) -> UUID:
    if context.membership is None or context.principal.principal_type != "user":
        raise HTTPException(status_code=403, detail="User membership required")
    return context.membership.user_id


def _audit(session: AsyncSession, context: WorkspaceContext, action: str, row_id: UUID) -> None:
    session.add(
        AuditLog(
            workspace_id=context.workspace.id,
            actor_id=_actor(context),
            actor_type="user",
            action=action,
            resource_type="notification_alert",
            resource_id=row_id,
            outcome="success",
            request_id=context.correlation_id,
            change_summary=action.replace("_", " "),
            metadata_={},
            created_at=datetime.now(UTC),
        )
    )


async def _rule(session: AsyncSession, workspace_id: UUID, rule_id: UUID) -> NotificationAlertRule:
    row = await session.scalar(
        select(NotificationAlertRule).where(
            NotificationAlertRule.id == rule_id,
            NotificationAlertRule.workspace_id == workspace_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Alert rule not found")
    return row


async def _policy_check(session: AsyncSession, workspace_id: UUID, policy_id: UUID | None) -> None:
    if policy_id is None:
        return
    found = await session.scalar(
        select(NotificationEscalationPolicy.id).where(
            NotificationEscalationPolicy.id == policy_id,
            NotificationEscalationPolicy.workspace_id == workspace_id,
            NotificationEscalationPolicy.enabled.is_(True),
        )
    )
    if found is None:
        raise HTTPException(status_code=422, detail="Escalation policy is unavailable")


@router.get("/workspaces/{workspace_id}/notification-alert-rules")
async def list_alert_rules(
    workspace_id: WorkspaceId, _context: ReadContext, session: Session
) -> dict[str, object]:
    rows = (
        await session.scalars(
            select(NotificationAlertRule)
            .where(NotificationAlertRule.workspace_id == workspace_id)
            .order_by(NotificationAlertRule.name)
        )
    ).all()
    return {"data": [_rule_item(row) for row in rows]}


@router.get("/workspaces/{workspace_id}/notification-alert-metrics")
async def list_alert_metrics(workspace_id: WorkspaceId, _context: ReadContext) -> dict[str, object]:
    del workspace_id
    return {"data": [{"key": key, "label": key.replace(".", " ")} for key in WORKSPACE_METRICS]}


@router.post("/workspaces/{workspace_id}/notification-alert-rules", status_code=201)
async def create_alert_rule(
    workspace_id: WorkspaceId,
    payload: AlertRuleInput,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    await _policy_check(session, workspace_id, payload.escalation_policy_id)
    row = NotificationAlertRule(
        workspace_id=workspace_id,
        created_by=_actor(context),
        promql=None,
        **payload.model_dump(),
        next_evaluation_at=datetime.now(UTC),
    )
    session.add(row)
    try:
        await session.flush()
        _audit(session, context, "notification.alert_rule_created", row.id)
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Alert rule name already exists") from exc
    await session.refresh(row)
    return {"data": _rule_item(row)}


@router.put("/workspaces/{workspace_id}/notification-alert-rules/{rule_id}")
async def update_alert_rule(
    workspace_id: WorkspaceId,
    rule_id: UUID,
    payload: AlertRuleInput,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    row = await _rule(session, workspace_id, rule_id)
    await _policy_check(session, workspace_id, payload.escalation_policy_id)
    for key, value in payload.model_dump().items():
        setattr(row, key, value)
    if not row.enabled:
        await resolve_rule_alert(session, row, datetime.now(UTC))
    row.next_evaluation_at = datetime.now(UTC)
    _audit(session, context, "notification.alert_rule_updated", row.id)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Alert rule name already exists") from exc
    await session.refresh(row)
    return {"data": _rule_item(row)}


@router.post("/workspaces/{workspace_id}/notification-alert-rules/{rule_id}/test")
async def test_alert_rule(
    workspace_id: WorkspaceId,
    rule_id: UUID,
    _context: ManageContext,
    session: Session,
) -> dict[str, object]:
    row = await _rule(session, workspace_id, rule_id)
    value = await workspace_metric_value(session, row, datetime.now(UTC))
    return {
        "data": {
            "observed_value": value,
            "condition_met": threshold_met(value, row.operator, row.threshold),
            "meaning": "preview_only_no_alert_state_change",
        }
    }


@router.get("/workspaces/{workspace_id}/notification-alert-rules/{rule_id}/evaluations")
async def rule_evaluations(
    workspace_id: WorkspaceId,
    rule_id: UUID,
    _context: ReadContext,
    session: Session,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    await _rule(session, workspace_id, rule_id)
    filters = [
        NotificationAlertRuleEvaluation.workspace_id == workspace_id,
        NotificationAlertRuleEvaluation.rule_id == rule_id,
    ]
    total = await session.scalar(
        select(func.count(NotificationAlertRuleEvaluation.id)).where(*filters)
    )
    rows = (
        await session.scalars(
            select(NotificationAlertRuleEvaluation)
            .where(*filters)
            .order_by(NotificationAlertRuleEvaluation.evaluated_at.desc())
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return {
        "data": {
            "items": [
                {
                    "id": str(row.id),
                    "status": row.status,
                    "observed_value": row.observed_value,
                    "condition_met": row.condition_met,
                    "evaluated_at": row.evaluated_at.isoformat(),
                }
                for row in rows
            ],
            "total": total or 0,
        }
    }


@router.get("/workspaces/{workspace_id}/notification-alerts")
async def list_notification_alerts(
    workspace_id: WorkspaceId,
    _context: ReadContext,
    session: Session,
    status: Annotated[
        Literal["pending", "firing", "acknowledged", "resolved"] | None, Query()
    ] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    filters = [NotificationAlert.workspace_id == workspace_id]
    if status:
        filters.append(NotificationAlert.status == status)
    total = await session.scalar(select(func.count(NotificationAlert.id)).where(*filters))
    rows = (
        await session.scalars(
            select(NotificationAlert)
            .where(*filters)
            .order_by(NotificationAlert.last_seen_at.desc())
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return {"data": {"items": [_alert_item(row) for row in rows], "total": total or 0}}


@router.get("/workspaces/{workspace_id}/notification-alerts/{alert_id}")
async def get_notification_alert(
    workspace_id: WorkspaceId,
    alert_id: UUID,
    _context: ReadContext,
    session: Session,
) -> dict[str, object]:
    row = await session.scalar(
        select(NotificationAlert).where(
            NotificationAlert.id == alert_id,
            NotificationAlert.workspace_id == workspace_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"data": _alert_item(row)}


@router.post("/workspaces/{workspace_id}/notification-alerts/{alert_id}/acknowledge")
async def acknowledge_notification_alert(
    workspace_id: WorkspaceId,
    alert_id: UUID,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    row = await session.scalar(
        select(NotificationAlert)
        .where(NotificationAlert.id == alert_id, NotificationAlert.workspace_id == workspace_id)
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    if row.status not in {"firing", "acknowledged"}:
        raise HTTPException(status_code=409, detail="Only firing alerts can be acknowledged")
    if row.status == "firing":
        row.status = "acknowledged"
        row.acknowledged_at = datetime.now(UTC)
        row.acknowledged_by = _actor(context)
        _audit(session, context, "notification.alert_acknowledged", row.id)
        await session.commit()
    return {"data": _alert_item(row)}


@router.put("/workspaces/{workspace_id}/notification-alerts/{alert_id}/assignment")
async def assign_notification_alert(
    workspace_id: WorkspaceId,
    alert_id: UUID,
    payload: AlertAssignment,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    row = await session.scalar(
        select(NotificationAlert)
        .where(NotificationAlert.id == alert_id, NotificationAlert.workspace_id == workspace_id)
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    if payload.user_id is not None:
        member = await session.scalar(
            select(WorkspaceMembership.id).where(
                WorkspaceMembership.workspace_id == workspace_id,
                WorkspaceMembership.user_id == payload.user_id,
                WorkspaceMembership.status == "active",
                WorkspaceMembership.suspended_at.is_(None),
            )
        )
        if member is None:
            raise HTTPException(status_code=422, detail="Assignee is not an active member")
    row.assigned_to = payload.user_id
    _audit(session, context, "notification.alert_assigned", row.id)
    await session.commit()
    return {"data": _alert_item(row)}


@router.put("/workspaces/{workspace_id}/notification-alerts/{alert_id}/silence")
async def silence_notification_alert(
    workspace_id: WorkspaceId,
    alert_id: UUID,
    payload: AlertSilence,
    context: ManageContext,
    session: Session,
) -> dict[str, object]:
    row = await session.scalar(
        select(NotificationAlert)
        .where(NotificationAlert.id == alert_id, NotificationAlert.workspace_id == workspace_id)
        .with_for_update()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    if payload.until is not None:
        if payload.until.tzinfo is None or payload.until <= datetime.now(UTC):
            raise HTTPException(
                status_code=422, detail="Silence end must be a future timezone-aware time"
            )
    row.silenced_until = payload.until
    _audit(
        session,
        context,
        "notification.alert_silenced" if payload.until else "notification.alert_unsilenced",
        row.id,
    )
    await session.commit()
    return {"data": _alert_item(row)}
