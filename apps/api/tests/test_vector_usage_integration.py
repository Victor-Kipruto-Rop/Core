"""Live PostgreSQL acceptance for embedding quota reservations and accounting."""

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from platform_api.database.engine import SessionFactory, engine
from platform_api.models.core import Workspace
from platform_api.models.vector import EmbeddingUsage, KnowledgeBase
from platform_api.vector import usage as embedding_usage
from platform_api.vector.engine import VectorOperationError
from sqlalchemy import delete, select

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1"
_TEXTS = ["synthetic quota reservation input"]


@dataclass(frozen=True)
class _QuotaScenario:
    workspace_id: UUID
    knowledge_base_id: UUID


@asynccontextmanager
async def _isolated_engine() -> AsyncIterator[None]:
    await engine.dispose()
    try:
        yield
    finally:
        await engine.dispose()


async def _create_scenario() -> _QuotaScenario:
    scenario = _QuotaScenario(uuid4(), uuid4())
    async with SessionFactory() as session:
        session.add(
            Workspace(
                id=scenario.workspace_id,
                name="Embedding quota acceptance",
                slug=f"phase12-quota-{scenario.workspace_id.hex}",
                status="active",
                settings={
                    "embedding_quota": {
                        "monthly_token_limit": 15,
                        "monthly_budget_micros": 1_000_000,
                    }
                },
            )
        )
        await session.flush()
        session.add(
            KnowledgeBase(
                id=scenario.knowledge_base_id,
                workspace_id=scenario.workspace_id,
                name="Embedding quota acceptance",
                provider="openai",
                model="text-embedding-3-small",
                dimension=3,
                external_embedding_authorized=True,
                cost_per_million_tokens_micros=20_000,
                collection=f"phase12-quota-{scenario.knowledge_base_id.hex}",
            )
        )
        await session.commit()
    return scenario


async def _remove_scenario(scenario: _QuotaScenario) -> None:
    async with SessionFactory() as session:
        await session.execute(
            delete(EmbeddingUsage).where(EmbeddingUsage.workspace_id == scenario.workspace_id)
        )
        await session.execute(
            delete(KnowledgeBase).where(KnowledgeBase.id == scenario.knowledge_base_id)
        )
        await session.execute(delete(Workspace).where(Workspace.id == scenario.workspace_id))
        await session.commit()


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL.",
)
async def test_quota_reservations_are_serialized_and_month_scoped(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_engine():
        scenario = await _create_scenario()
        provider_started = asyncio.Event()
        finish_provider = asyncio.Event()
        provider_calls = 0

        async def delayed_embedding(
            texts: list[str], provider: str, model: str, dimension: int
        ) -> list[list[float]]:
            nonlocal provider_calls
            provider_calls += 1
            provider_started.set()
            await finish_provider.wait()
            return [[0.1, 0.2, 0.3] for _ in texts]

        monkeypatch.setattr(embedding_usage, "embed", delayed_embedding)
        current_month = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        async with SessionFactory() as session:
            knowledge_base = await session.get(KnowledgeBase, scenario.knowledge_base_id)
            assert knowledge_base is not None
            session.add(
                EmbeddingUsage(
                    workspace_id=scenario.workspace_id,
                    knowledge_base_id=scenario.knowledge_base_id,
                    provider="openai",
                    model=knowledge_base.model,
                    input_tokens=1_000_000,
                    cost_micros=1_000_000,
                    status="completed",
                    created_at=current_month - timedelta(seconds=1),
                    completed_at=current_month - timedelta(seconds=1),
                )
            )
            await session.commit()

        async def invoke() -> list[list[float]]:
            async with SessionFactory() as session:
                knowledge_base = await session.get(KnowledgeBase, scenario.knowledge_base_id)
                assert knowledge_base is not None
                return await embedding_usage.embed_with_quota(
                    session,
                    embedding_usage.embedding_configuration(knowledge_base),
                    _TEXTS,
                )

        first_request = asyncio.create_task(invoke())
        try:
            await asyncio.wait_for(provider_started.wait(), timeout=10)
            with pytest.raises(VectorOperationError, match="embedding_quota_exceeded"):
                await invoke()
        finally:
            finish_provider.set()
        assert await first_request == [[0.1, 0.2, 0.3]]
        assert provider_calls == 1

        async with SessionFactory() as session:
            usage_rows = list(
                (
                    await session.scalars(
                        select(EmbeddingUsage).where(
                            EmbeddingUsage.workspace_id == scenario.workspace_id
                        )
                    )
                ).all()
            )
        assert len(usage_rows) == 2
        assert sorted(row.status for row in usage_rows) == ["completed", "completed"]
        await _remove_scenario(scenario)


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL.",
)
async def test_provider_failure_is_recorded_as_unknown_usage(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _isolated_engine():
        scenario = await _create_scenario()

        async def fail_embedding(
            texts: list[str], provider: str, model: str, dimension: int
        ) -> list[list[float]]:
            raise VectorOperationError("synthetic_provider_failure")

        monkeypatch.setattr(embedding_usage, "embed", fail_embedding)
        try:
            async with SessionFactory() as session:
                knowledge_base = await session.get(KnowledgeBase, scenario.knowledge_base_id)
                assert knowledge_base is not None
                with pytest.raises(VectorOperationError, match="synthetic_provider_failure"):
                    await embedding_usage.embed_with_quota(
                        session,
                        embedding_usage.embedding_configuration(knowledge_base),
                        _TEXTS,
                    )

            async with SessionFactory() as session:
                usage_row = await session.scalar(
                    select(EmbeddingUsage).where(
                        EmbeddingUsage.workspace_id == scenario.workspace_id
                    )
                )
            assert usage_row is not None
            assert usage_row.status == "unknown"
            assert usage_row.error_type == "synthetic_provider_failure"
            assert usage_row.completed_at is not None
        finally:
            await _remove_scenario(scenario)
