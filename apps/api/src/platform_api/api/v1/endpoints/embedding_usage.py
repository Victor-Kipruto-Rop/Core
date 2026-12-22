"""Recorded workspace embedding estimates, not provider billing."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.vector import EmbeddingUsage
from ....vector.usage import workspace_embedding_quota

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["embedding-usage"])

RECENT_LIMIT = 50


@router.get("/embedding-usage")
async def get_workspace_embedding_usage(
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    now = datetime.now(UTC)
    month_start = datetime(now.year, now.month, 1, tzinfo=UTC)
    usage = EmbeddingUsage
    # This matches the statuses retained by the quota ledger, not a final invoice.
    # Window aggregates and the recent sample share a single statement snapshot.
    rows = (
        await session.execute(
            select(
                usage.id,
                usage.provider,
                usage.model,
                usage.status,
                usage.input_tokens,
                usage.cost_micros,
                usage.created_at,
                func.count().over().label("total"),
                func.count().filter(usage.status == "completed").over().label("completed"),
                func.count().filter(usage.status == "reserved").over().label("reserved"),
                func.count().filter(usage.status == "unknown").over().label("unknown"),
                func.sum(usage.input_tokens).over().label("tokens_total"),
                func.sum(usage.cost_micros).over().label("cost_total"),
            )
            .where(
                usage.workspace_id == context.workspace.id,
                usage.created_at >= month_start,
                usage.created_at <= now,
                usage.status.in_(("completed", "reserved", "unknown")),
            )
            .order_by(usage.created_at.desc(), usage.id.desc())
            .limit(RECENT_LIMIT)
        )
    ).all()
    top = rows[0] if rows else None
    tokens_limit, budget_micros = workspace_embedding_quota(context.workspace)
    return {
        "data": {
            "period_start": month_start.isoformat(),
            "as_of": now.isoformat(),
            "quota": {"tokens_limit": tokens_limit, "budget_micros": budget_micros},
            "totals": {
                "records": top.total if top else 0,
                "completed": top.completed if top else 0,
                "reserved": top.reserved if top else 0,
                "unknown": top.unknown if top else 0,
                "estimated_tokens": int(top.tokens_total) if top else None,
                "estimated_cost_micros": int(top.cost_total) if top else None,
            },
            "items": [
                {
                    "id": str(row.id),
                    "provider": row.provider,
                    "model": row.model,
                    "status": row.status,
                    "estimated_tokens": row.input_tokens,
                    "estimated_cost_micros": row.cost_micros,
                    "recorded_at": row.created_at.isoformat(),
                }
                for row in rows
            ],
        },
        "meta": {"request_id": context.correlation_id},
    }
