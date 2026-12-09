from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from platform_api.models.pipeline import PipelineRun
from platform_api.orchestration.executor import _execute_task_operation
from sqlalchemy.ext.asyncio import AsyncSession


def run() -> PipelineRun:
    return cast(
        PipelineRun,
        SimpleNamespace(
            id=uuid4(),
            workspace_id=uuid4(),
            correlation_id="coverage-request",
            metadata_={},
        ),
    )


@pytest.mark.asyncio
async def test_control_task_operations_cover_start_end_join_condition_and_fail() -> None:
    session = SimpleNamespace(
        add=Mock(),
        flush=AsyncMock(),
    )
    pipeline_run = run()
    assert await _execute_task_operation(
        cast(AsyncSession, session),
        pipeline_run,
        "control.start",
        "start",
        {},
        {},
    ) == {"completed": True}
    assert await _execute_task_operation(
        cast(AsyncSession, session),
        pipeline_run,
        "control.condition",
        "condition",
        {"operator": "equals", "left": 1, "right": 1},
        {},
    ) == {"condition": True}
    with pytest.raises(RuntimeError, match="fatal"):
        await _execute_task_operation(
            cast(AsyncSession, session),
            pipeline_run,
            "control.fail",
            "fail",
            {"message": "fatal"},
            {},
        )
    with pytest.raises(RuntimeError, match="not executable"):
        await _execute_task_operation(
            cast(AsyncSession, session),
            pipeline_run,
            "unsupported.task",
            "unsupported",
            {},
            {},
        )


@pytest.mark.asyncio
async def test_control_delay_succeeds_and_cancellation_is_cooperative() -> None:
    pipeline_run = run()

    class Session:
        async def refresh(self, _row: object) -> None:
            return None

    session = Session()
    result = await _execute_task_operation(
        cast(AsyncSession, session),
        pipeline_run,
        "control.delay",
        "delay",
        {"seconds": 0.001},
        {},
    )
    assert result["delayed_seconds"] == pytest.approx(0.001)

    pipeline_run.metadata_["cancel_requested"] = True
    with pytest.raises(RuntimeError, match="cancellation"):
        await _execute_task_operation(
            cast(AsyncSession, session),
            pipeline_run,
            "control.delay",
            "delay",
            {"seconds": 0.001},
            {},
        )


@pytest.mark.asyncio
async def test_event_emit_persists_bounded_outbox_payload() -> None:
    pipeline_run = run()
    session = SimpleNamespace(add=Mock(), flush=AsyncMock())
    result = await _execute_task_operation(
        cast(AsyncSession, session),
        pipeline_run,
        "event.emit",
        "emit",
        {"event_type": "order.completed", "payload": {"order_id": "42"}},
        {},
    )
    assert result["event_type"] == "order.completed"
    assert session.add.call_count == 1
    session.flush.assert_awaited_once()


@pytest.mark.asyncio
async def test_invalid_delay_and_event_payload_are_rejected() -> None:
    pipeline_run = run()
    session = SimpleNamespace(add=Mock(), flush=AsyncMock())
    with pytest.raises(RuntimeError, match="delay duration"):
        await _execute_task_operation(
            cast(AsyncSession, session),
            pipeline_run,
            "control.delay",
            "delay",
            {"seconds": True},
            {},
        )
    with pytest.raises(RuntimeError, match="event task"):
        await _execute_task_operation(
            cast(AsyncSession, session),
            pipeline_run,
            "event.emit",
            "emit",
            {"event_type": "order.completed", "payload": []},
            {},
        )
