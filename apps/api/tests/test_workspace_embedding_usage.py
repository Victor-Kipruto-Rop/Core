from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

from platform_api.api.v1.endpoints.embedding_usage import get_workspace_embedding_usage
from sqlalchemy.dialects import postgresql


def _context() -> SimpleNamespace:
    return SimpleNamespace(
        workspace=SimpleNamespace(id=uuid4(), settings={}),
        correlation_id="embedding-fixture",
    )


async def test_workspace_usage_missing_is_not_estimated_zero() -> None:
    context = _context()
    db = SimpleNamespace(execute=AsyncMock(return_value=Mock(all=Mock(return_value=[]))))
    result = await get_workspace_embedding_usage(context, db)
    assert result["data"]["items"] == []
    assert result["data"]["totals"] == {
        "records": 0,
        "completed": 0,
        "reserved": 0,
        "unknown": 0,
        "estimated_tokens": None,
        "estimated_cost_micros": None,
    }
    db.execute.assert_awaited_once()
    sql = db.execute.await_args.args[0].compile(dialect=postgresql.dialect())
    assert "embedding_usage.workspace_id =" in str(sql)
    assert context.workspace.id in sql.params.values()
    assert "embedding_usage.created_at >=" in str(sql)
    assert "embedding_usage.created_at <=" in str(sql)
    assert 50 in sql.params.values()


async def test_workspace_usage_preserves_recorded_zero_and_aggregate_over_recent_limit() -> None:
    context = _context()
    row = SimpleNamespace(
        id=uuid4(),
        provider="ollama",
        model="fixture-embedding",
        status="reserved",
        input_tokens=2,
        cost_micros=0,
        created_at=datetime.now(UTC),
        total=54,
        completed=48,
        reserved=3,
        unknown=3,
        tokens_total=108,
        cost_total=0,
        error_type="Withhold internal failure information",
    )
    db = SimpleNamespace(execute=AsyncMock(return_value=Mock(all=Mock(return_value=[row]))))
    result = await get_workspace_embedding_usage(context, db)
    assert result["data"]["totals"]["records"] == 54
    assert result["data"]["totals"]["estimated_cost_micros"] == 0
    assert result["data"]["totals"]["reserved"] == 3
    assert result["data"]["totals"]["unknown"] == 3
    assert result["data"]["items"] == [
        {
            "id": str(row.id),
            "provider": row.provider,
            "model": row.model,
            "status": row.status,
            "estimated_tokens": row.input_tokens,
            "estimated_cost_micros": 0,
            "recorded_at": row.created_at.isoformat(),
        }
    ]
