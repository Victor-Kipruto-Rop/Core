"""Measure Phase 14 graph validation and persisted draft writes on disposable PostgreSQL."""

import asyncio
import json
import math
import os
import time
from statistics import mean
from types import SimpleNamespace
from typing import cast
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import Request
from platform_api.api.v1.endpoints.pipelines import save_pipeline_draft
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.core import User, Workspace
from platform_api.models.pipeline import Pipeline
from platform_api.orchestration.dag import validate_definition
from platform_api.schemas.resources import PipelineDraftWrite
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

GRAPH_P95_LIMIT_MS = 250.0
DRAFT_P95_LIMIT_MS = 500.0
DRAFT_MIN_WRITES_PER_SECOND = 10.0
GRAPH_SAMPLES = 50
DRAFT_SAMPLES = 30


def percentile(samples: list[float], value: int) -> float:
    ordered = sorted(samples)
    return ordered[max(0, math.ceil(value / 100 * len(ordered)) - 1)]


def graph(node_count: int = 100) -> dict[str, object]:
    nodes: list[dict[str, object]] = [
        {
            "id": f"step-{index}",
            "type": "event.emit",
            "config": {"event_type": "phase14.synthetic", "payload": {}},
            "position": {"x": index * 40, "y": 80},
        }
        for index in range(node_count)
    ]
    edges: list[dict[str, str]] = [
        {"source": f"step-{index}", "target": f"step-{index + 1}"}
        for index in range(node_count - 1)
    ]
    return {"schema_version": 1, "nodes": nodes, "edges": edges}


async def measure_drafts(database_url: str, definition: dict[str, object]) -> dict[str, float]:
    parsed = urlsplit(database_url)
    if parsed.hostname not in {"127.0.0.1", "localhost"} or parsed.path != "/phase14_test":
        raise ValueError("Benchmark requires a disposable localhost/phase14_test database")
    engine = create_async_engine(database_url, pool_pre_ping=True)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    user_id = None
    workspace_id = None
    samples: list[float] = []
    try:
        async with factory() as session:
            user = User(email=f"phase14-bench-{uuid4().hex}@example.test", display_name="Bench")
            workspace = Workspace(name="Phase 14 benchmark", slug=f"phase14-bench-{uuid4().hex}")
            session.add_all([user, workspace])
            await session.commit()
            user_id, workspace_id = user.id, workspace.id
            pipeline = Pipeline(workspace_id=workspace.id, name="Synthetic graph")
            session.add(pipeline)
            await session.commit()
            context = cast(
                WorkspaceContext,
                SimpleNamespace(
                    membership=SimpleNamespace(user_id=user.id),
                    principal=SimpleNamespace(principal_type="user"),
                    correlation_id="phase14-benchmark",
                ),
            )
            request = cast(
                Request, SimpleNamespace(state=SimpleNamespace(correlation_id="phase14-benchmark"))
            )
            revision = 0
            for index in range(DRAFT_SAMPLES + 5):
                payload = PipelineDraftWrite(definition=definition, expected_revision=revision)
                started = time.perf_counter()
                result = await save_pipeline_draft(
                    workspace.id, pipeline.id, payload, request, context, session
                )
                elapsed_ms = (time.perf_counter() - started) * 1000
                revision = cast(dict[str, object], result["data"])["revision"]
                if not isinstance(revision, int):
                    raise AssertionError("Draft revision was not persisted")
                if index >= 5:
                    samples.append(elapsed_ms)
    finally:
        async with factory() as session:
            if workspace_id is not None:
                await session.execute(delete(Workspace).where(Workspace.id == workspace_id))
            if user_id is not None:
                await session.execute(delete(User).where(User.id == user_id))
            await session.commit()
        await engine.dispose()
    return {
        "p95_ms": round(percentile(samples, 95), 2),
        "mean_ms": round(mean(samples), 2),
        "writes_per_second": round(1000 / mean(samples), 2),
    }


async def main() -> None:
    database_url = os.environ.get("PHASE14_TEST_DATABASE_URL")
    if not database_url:
        raise SystemExit("Set PHASE14_TEST_DATABASE_URL to a disposable PostgreSQL database")
    definition = graph()
    graph_samples: list[float] = []
    for _ in range(GRAPH_SAMPLES):
        started = time.perf_counter()
        order = validate_definition(definition)
        graph_samples.append((time.perf_counter() - started) * 1000)
        if len(order) != 100:
            raise AssertionError("Synthetic graph did not validate")
    graph_p95 = round(percentile(graph_samples, 95), 2)
    draft = await measure_drafts(database_url, definition)
    passed = (
        graph_p95 <= GRAPH_P95_LIMIT_MS
        and draft["p95_ms"] <= DRAFT_P95_LIMIT_MS
        and draft["writes_per_second"] >= DRAFT_MIN_WRITES_PER_SECOND
    )
    print(
        json.dumps(
            {
                "workload": (
                    "100-node synthetic graph; 50 validations; "
                    "30 sequential draft writes after 5 warmups"
                ),
                "graph_validation_p95_ms": graph_p95,
                "draft": draft,
                "limits": {
                    "graph_validation_p95_ms": GRAPH_P95_LIMIT_MS,
                    "draft_write_p95_ms": DRAFT_P95_LIMIT_MS,
                    "draft_min_writes_per_second": DRAFT_MIN_WRITES_PER_SECOND,
                },
                "passed": passed,
            },
            indent=2,
        )
    )
    if not passed:
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
