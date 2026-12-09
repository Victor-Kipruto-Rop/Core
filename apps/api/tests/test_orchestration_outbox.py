from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from platform_api.models.audit import OutboxEvent
from platform_api.models.pipeline import PipelineRun
from platform_api.orchestration import outbox
from platform_api.tasks import orchestration as orchestration_tasks
from sqlalchemy.ext.asyncio import AsyncSession


class Rows:
    def __init__(self, values: list[object]) -> None:
        self.values = values

    def all(self) -> list[object]:
        return self.values


class PublisherSession:
    def __init__(
        self,
        state: dict[str, int],
        *,
        event: object,
        scalars_results: list[list[object]] | None = None,
        scalar_results: list[object] | None = None,
    ) -> None:
        self.state = state
        self.event = event
        self.scalars_results = iter(scalars_results or [])
        self.scalar_results = iter(scalar_results or [])
        self.added: list[object] = []

    async def __aenter__(self) -> PublisherSession:
        return self

    async def __aexit__(self, *_: object) -> None:
        return None

    def begin_nested(self) -> PublisherSession:
        return self

    async def scalars(self, _statement: object) -> Rows:
        return Rows(next(self.scalars_results))

    async def scalar(self, _statement: object) -> object:
        return next(self.scalar_results)

    def add(self, value: object) -> None:
        self.added.append(value)

    async def flush(self) -> None:
        for value in self.added:
            if isinstance(value, PipelineRun) and value.id is None:
                value.id = uuid4()

    async def commit(self) -> None:
        self.state["commits"] += 1

    async def get(self, _model: object, _key: object) -> object:
        return self.event


@pytest.mark.asyncio
async def test_publisher_commits_event_triggered_run_before_broker_dispatch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime.now(UTC)
    workspace_id = uuid4()
    pipeline_id = uuid4()
    version_id = uuid4()
    event = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        event_type="pipeline.source.completed",
        aggregate_type="pipeline_run",
        aggregate_id=uuid4(),
        payload={"record_count": 4},
        status="pending",
        attempt_count=0,
        available_at=now,
        created_at=now,
        published_at=None,
    )
    subscription = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        pipeline_id=pipeline_id,
        event_type=event.event_type,
        source_id=None,
        enabled=True,
        filter_={},
    )
    pipeline = SimpleNamespace(
        id=pipeline_id,
        workspace_id=workspace_id,
        deleted_at=None,
        status="published",
        published_version_id=version_id,
    )
    version = SimpleNamespace(
        id=version_id,
        pipeline_id=pipeline_id,
        workspace_id=workspace_id,
        published_at=now,
    )
    state = {"commits": 0}
    selection_session = PublisherSession(
        state,
        event=event,
        scalars_results=[[event], [subscription]],
        scalar_results=[pipeline, version, None],
    )
    update_session = PublisherSession(state, event=event)
    sessions = iter([selection_session, update_session])
    monkeypatch.setattr(outbox, "SessionFactory", lambda: cast(AsyncSession, next(sessions)))

    class Task:
        @staticmethod
        def apply_async(*, args: list[str], task_id: str) -> None:
            assert state["commits"] == 1
            assert args == [task_id]

    monkeypatch.setattr(
        orchestration_tasks,
        "execute_pipeline_run_task",
        Task(),
    )

    async def dispatch_in_test(
        function: Callable[..., None], *, args: list[str], task_id: str
    ) -> None:
        function(args=args, task_id=task_id)

    monkeypatch.setattr(outbox.asyncio, "to_thread", dispatch_in_test)

    result = await outbox.publish_pending_events()

    assert result == {"published": 1, "triggered": 1, "failed": 0}
    assert state["commits"] == 2
    assert event.status == "published"
    assert event.published_at is not None
    assert selection_session.added[0].status == "queued"


@pytest.mark.asyncio
async def test_webhook_event_is_enqueued_without_committing_the_caller_transaction() -> None:
    class Session:
        def __init__(self) -> None:
            self.event: OutboxEvent | None = None
            self.commit_count = 0

        def add(self, value: OutboxEvent) -> None:
            self.event = value

        async def flush(self) -> None:
            assert self.event is not None
            self.event.id = uuid4()

        async def commit(self) -> None:
            self.commit_count += 1

    session = Session()
    workspace_id = uuid4()
    source_id = uuid4()

    event = await outbox.enqueue_webhook_event(
        cast(AsyncSession, session),
        workspace_id=workspace_id,
        source_id=source_id,
        payload={"idempotency_key": "receipt-1"},
    )

    assert event.status == "pending"
    assert event.workspace_id == workspace_id
    assert event.aggregate_id == source_id
    assert event.payload == {
        "source_id": str(source_id),
        "data": {"idempotency_key": "receipt-1"},
    }
    assert session.commit_count == 0


def test_outbox_retry_delay_uses_bounded_exponential_backoff(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        outbox,
        "get_settings",
        lambda: SimpleNamespace(orchestration_retry_backoff_seconds=3),
    )

    assert outbox._retry_delay(1) == timedelta(seconds=3)
    assert outbox._retry_delay(2) == timedelta(seconds=6)
    assert outbox._retry_delay(100) == timedelta(seconds=3600)
