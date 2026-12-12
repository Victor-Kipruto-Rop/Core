"""Conservative workspace-scoped embedding quotas and estimated spend."""

import ipaddress
import math
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import cast
from urllib.parse import urlsplit
from uuid import UUID

from platform_shared import get_settings
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.core import Workspace
from ..models.vector import EmbeddingUsage, KnowledgeBase
from .engine import VectorOperationError, embed

DEFAULT_MONTHLY_TOKEN_LIMIT = 1_000_000
DEFAULT_MONTHLY_BUDGET_MICROS = 25_000_000


@dataclass(frozen=True)
class EmbeddingConfiguration:
    id: UUID
    workspace_id: UUID
    provider: str
    model: str
    dimension: int
    external_embedding_authorized: bool
    cost_per_million_tokens_micros: int


def embedding_configuration(knowledge_base: KnowledgeBase) -> EmbeddingConfiguration:
    return EmbeddingConfiguration(
        id=knowledge_base.id,
        workspace_id=knowledge_base.workspace_id,
        provider=knowledge_base.provider,
        model=knowledge_base.model,
        dimension=knowledge_base.dimension,
        external_embedding_authorized=knowledge_base.external_embedding_authorized,
        cost_per_million_tokens_micros=knowledge_base.cost_per_million_tokens_micros,
    )


def embedding_provider_is_authorized(
    provider: str,
    ollama_url: str,
    external_embedding_authorized: bool,
) -> bool:
    if provider == "openai":
        return external_embedding_authorized
    if provider != "ollama":
        return False
    parsed_url = urlsplit(ollama_url)
    hostname = parsed_url.hostname
    if (
        parsed_url.scheme not in {"http", "https"}
        or hostname is None
        or parsed_url.username is not None
        or parsed_url.password is not None
    ):
        return False
    if hostname.casefold() in {"localhost", "ollama"} or hostname.casefold().endswith(
        (".internal", ".local", ".svc.cluster.local")
    ):
        return True
    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        return external_embedding_authorized
    return (
        address.is_private or address.is_loopback or address.is_link_local
    ) or external_embedding_authorized


def estimate_input_tokens(texts: list[str]) -> int:
    return sum(max(1, math.ceil(len(text.encode("utf-8")) / 3)) for text in texts)


def workspace_embedding_quota(workspace: Workspace) -> tuple[int, int]:
    raw_quota = workspace.settings.get("embedding_quota")
    if not isinstance(raw_quota, dict):
        return DEFAULT_MONTHLY_TOKEN_LIMIT, DEFAULT_MONTHLY_BUDGET_MICROS
    raw_quota = cast(dict[str, object], raw_quota)
    token_limit = raw_quota.get("monthly_token_limit")
    budget_micros = raw_quota.get("monthly_budget_micros")
    if (
        isinstance(token_limit, int)
        and token_limit > 0
        and isinstance(budget_micros, int)
        and budget_micros >= 0
    ):
        return token_limit, budget_micros
    return DEFAULT_MONTHLY_TOKEN_LIMIT, DEFAULT_MONTHLY_BUDGET_MICROS


async def embed_with_quota(
    session: AsyncSession,
    knowledge_base: EmbeddingConfiguration,
    texts: list[str],
    *,
    job_id: UUID | None = None,
) -> list[list[float]]:
    settings = get_settings()
    if not embedding_provider_is_authorized(
        knowledge_base.provider,
        settings.embedding_ollama_url,
        knowledge_base.external_embedding_authorized,
    ):
        raise VectorOperationError("external_embedding_not_authorized")
    workspace = await session.scalar(
        select(Workspace).where(Workspace.id == knowledge_base.workspace_id).with_for_update()
    )
    if workspace is None:
        raise VectorOperationError("embedding_workspace_unavailable")
    token_limit, budget_micros = workspace_embedding_quota(workspace)
    estimated_tokens = estimate_input_tokens(texts)
    estimated_cost = math.ceil(
        estimated_tokens * knowledge_base.cost_per_million_tokens_micros / 1_000_000
    )
    now = datetime.now(UTC)
    month_start = datetime(now.year, now.month, 1, tzinfo=UTC)
    used_tokens = int(
        await session.scalar(
            select(func.coalesce(func.sum(EmbeddingUsage.input_tokens), 0)).where(
                EmbeddingUsage.workspace_id == workspace.id,
                EmbeddingUsage.created_at >= month_start,
                EmbeddingUsage.status.in_(("reserved", "completed", "unknown")),
            )
        )
        or 0
    )
    used_cost = int(
        await session.scalar(
            select(func.coalesce(func.sum(EmbeddingUsage.cost_micros), 0)).where(
                EmbeddingUsage.workspace_id == workspace.id,
                EmbeddingUsage.created_at >= month_start,
                EmbeddingUsage.status.in_(("reserved", "completed", "unknown")),
            )
        )
        or 0
    )
    if used_tokens + estimated_tokens > token_limit or used_cost + estimated_cost > budget_micros:
        await session.rollback()
        raise VectorOperationError("embedding_quota_exceeded")
    usage = EmbeddingUsage(
        workspace_id=workspace.id,
        knowledge_base_id=knowledge_base.id,
        job_id=job_id,
        provider=knowledge_base.provider,
        model=knowledge_base.model,
        input_tokens=estimated_tokens,
        cost_micros=estimated_cost,
        status="reserved",
        created_at=now,
    )
    session.add(usage)
    await session.commit()
    try:
        vectors = await embed(
            texts,
            knowledge_base.provider,
            knowledge_base.model,
            knowledge_base.dimension,
        )
    except Exception as exc:
        usage.status = "unknown"
        usage.error_type = (
            str(exc)[:100] if isinstance(exc, VectorOperationError) else type(exc).__name__
        )
        usage.completed_at = datetime.now(UTC)
        await session.commit()
        raise
    usage.status = "completed"
    usage.completed_at = datetime.now(UTC)
    await session.commit()
    return vectors
