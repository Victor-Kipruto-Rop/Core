from __future__ import annotations

from collections.abc import Mapping
from types import SimpleNamespace
from typing import cast
from uuid import UUID, uuid4

import pytest
from platform_api.models.audit import OutboxEvent
from platform_api.models.pipeline import PipelineRun, PipelineTaskAttempt
from platform_api.orchestration import executor
from sqlalchemy.ext.asyncio import AsyncSession


class EventTaskSession:
    def __init__(self) -> None:
        self.run_id = uuid4()
        self.workspace_id = uuid4()
        self.event: OutboxEvent | None = None
        self.commit_count = 0
        self.run = SimpleNamespace(
            id=self.run_id,
            workspace_id=self.workspace_id,
            status="running",
            metadata_={},
            correlation_id="correlation-1",
            max_attempts=2,
            timeout_seconds=30,
        )
        self.task = SimpleNamespace(
            id=uuid4(),
            status="queued",
            started_at=None,
            completed_at=None,
            duration_ms=None,
            metadata_={},
            records_processed=0,
        )
        self.attempt = SimpleNamespace(
            worker_id="fixture-worker",
            status="queued",
            started_at=None,
            completed_at=None,
            heartbeat_at=None,
            duration_ms=None,
        )
        self.attempts: list[object] = [self.attempt]
        self.values = iter([self.task, self.attempt])

    async def __aenter__(self) -> EventTaskSession:
        return self

    async def __aexit__(self, *_: object) -> None:
        return None

    async def get(self, _model: object, _key: UUID) -> object:
        return self.run

    async def scalar(self, _statement: object) -> object:
        return next(self.values)

    def add(self, value: object) -> None:
        if isinstance(value, OutboxEvent):
            self.event = value
        elif isinstance(value, PipelineTaskAttempt):
            self.attempts.append(value)

    async def flush(self) -> None:
        if self.event is not None:
            self.event.id = uuid4()

    async def refresh(self, _value: object) -> None:
        return None

    async def rollback(self) -> None:
        return None

    async def commit(self) -> None:
        self.commit_count += 1


@pytest.mark.asyncio
async def test_event_emit_writes_workspace_scoped_outbox_event(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = EventTaskSession()
    monkeypatch.setattr(
        executor,
        "SessionFactory",
        lambda: cast(AsyncSession, session),
    )

    result = await executor._execute_task(
        session.run_id,
        "event.emit",
        {
            "_core_node_id": "emit-event",
            "event_type": "pipeline.source.completed",
            "payload": {"record_count": 3},
        },
        {},
    )

    assert session.event is not None
    assert session.event.workspace_id == session.workspace_id
    assert session.event.event_type == "pipeline.source.completed"
    assert session.event.aggregate_id == session.run_id
    assert session.event.payload == {
        "run_id": str(session.run_id),
        "task_id": "emit-event",
        "correlation_id": "correlation-1",
        "data": {"record_count": 3},
    }
    assert session.event.status == "pending"
    assert result == {
        "event_id": str(session.event.id),
        "event_type": "pipeline.source.completed",
    }
    assert session.commit_count == 2


@pytest.mark.asyncio
async def test_condition_task_evaluates_referenced_output(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = EventTaskSession()
    monkeypatch.setattr(
        executor,
        "SessionFactory",
        lambda: cast(AsyncSession, session),
    )

    result = await executor._execute_task(
        session.run_id,
        "control.condition",
        {
            "_core_node_id": "has-records",
            "operator": "greater_than",
            "left": {"from_task": "extract", "output": "records_extracted"},
            "right": 0,
        },
        {"extract": {"records_extracted": 4}},
    )

    assert result == {"condition": True}
    assert session.task.status == "succeeded"
    assert session.task.metadata_ == {"condition": True}


@pytest.mark.asyncio
async def test_unselected_branch_is_persisted_as_skipped(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = EventTaskSession()
    monkeypatch.setattr(
        executor,
        "SessionFactory",
        lambda: cast(AsyncSession, session),
    )

    result = await executor._execute_task(
        session.run_id,
        "control.end",
        {
            "_core_node_id": "empty-branch",
            "_core_branch_requirements": {"condition": "false"},
        },
        {"condition": {"condition": True}},
    )

    assert result == {"_core_skipped": True}
    assert session.task.status == "skipped"
    assert session.attempt.status == "skipped"
    assert session.task.metadata_ == {"skipped": True}


@pytest.mark.parametrize(
    ("config", "inputs", "expected"),
    [
        (
            {
                "operator": "contains",
                "left": {"from_task": "source", "output": "names"},
                "right": "user-1",
            },
            {"source": {"names": ["user-1", "user-2"]}},
            True,
        ),
        (
            {
                "operator": "is_absent",
                "left": {"from_task": "source", "output": "result"},
            },
            {"source": {"result": None}},
            True,
        ),
        (
            {
                "operator": "not_equals",
                "left": {"from_task": "source", "output": "result"},
                "right": "failed",
            },
            {"source": {"result": "succeeded"}},
            True,
        ),
    ],
)
def test_condition_operators_use_typed_values(
    config: dict[str, object],
    inputs: dict[str, object],
    expected: bool,
) -> None:
    assert executor._evaluate_condition(config, inputs) is expected


def test_condition_rejects_incompatible_runtime_operands() -> None:
    with pytest.raises(RuntimeError, match="incompatible types"):
        executor._evaluate_condition(
            {
                "operator": "greater_than",
                "left": {"from_task": "source", "output": "result"},
                "right": 0,
            },
            {"source": {"result": "many"}},
        )


@pytest.mark.asyncio
async def test_successful_retry_can_return_an_empty_output(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = EventTaskSession()
    attempts = 0

    async def execute_operation(
        _session: AsyncSession,
        _run: object,
        _task_type: str,
        _node_id: str,
        _config: Mapping[str, object],
        _inputs: Mapping[str, object],
    ) -> Mapping[str, object]:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise RuntimeError("temporary operation failure")
        return {}

    monkeypatch.setattr(
        executor,
        "SessionFactory",
        lambda: cast(AsyncSession, session),
    )
    monkeypatch.setattr(executor, "_execute_task_operation", execute_operation)
    monkeypatch.setattr(
        executor,
        "get_settings",
        lambda: SimpleNamespace(orchestration_retry_backoff_seconds=0),
    )

    result = await executor._execute_task(
        session.run_id,
        "control.start",
        {"_core_node_id": "start"},
        {},
    )

    assert result == {}
    assert attempts == 2
    assert session.task.status == "succeeded"
    assert len(session.attempts) == 2
    assert cast(PipelineTaskAttempt, session.attempts[0]).status == "failed"
    assert cast(PipelineTaskAttempt, session.attempts[1]).status == "succeeded"


@pytest.mark.asyncio
async def test_active_delay_stops_cooperatively_when_cancellation_is_requested() -> None:
    class CancellationSession:
        async def refresh(self, run: SimpleNamespace) -> None:
            run.metadata_ = {"cancel_requested": True}

    run = SimpleNamespace(metadata_={})

    with pytest.raises(RuntimeError, match="cancellation was requested"):
        await executor._execute_task_operation(
            cast(AsyncSession, CancellationSession()),
            cast(PipelineRun, run),
            "control.delay",
            "delay",
            {"seconds": 30},
            {},
        )


@pytest.mark.asyncio
async def test_active_task_attempt_is_cancelled_instead_of_failed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = EventTaskSession()

    async def cancel_operation(
        _session: AsyncSession,
        run: PipelineRun,
        _task_type: str,
        _node_id: str,
        _config: Mapping[str, object],
        _inputs: Mapping[str, object],
    ) -> Mapping[str, object]:
        run.metadata_ = {"cancel_requested": True}
        raise RuntimeError("Pipeline cancellation was requested.")

    monkeypatch.setattr(
        executor,
        "SessionFactory",
        lambda: cast(AsyncSession, session),
    )
    monkeypatch.setattr(executor, "_execute_task_operation", cancel_operation)
    dagster_cancellations: list[str] = []
    monkeypatch.setattr(
        executor,
        "request_dagster_run_cancellation",
        dagster_cancellations.append,
    )

    with pytest.raises(RuntimeError, match="cancellation was requested"):
        await executor._execute_task(
            session.run_id,
            "control.delay",
            {"_core_node_id": "delay"},
            {},
        )

    assert session.task.status == "cancelled"
    assert session.task.error_code == "CANCELLED"
    assert session.attempt.status == "cancelled"
    assert dagster_cancellations == [str(session.run_id)]
