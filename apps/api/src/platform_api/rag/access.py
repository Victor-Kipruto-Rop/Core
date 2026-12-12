"""Workspace and provider-consent checks shared by RAG workflows."""

from collections.abc import Sequence
from typing import cast
from uuid import UUID

from platform_shared import Settings
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.storage import StorageObject
from ..models.vector import KnowledgeBase
from ..vector.usage import embedding_provider_is_authorized


async def load_active_knowledge_bases(
    session: AsyncSession,
    workspace_id: UUID,
    knowledge_base_ids: Sequence[UUID],
) -> list[KnowledgeBase] | None:
    knowledge_bases = list(
        (
            await session.scalars(
                select(KnowledgeBase).where(
                    KnowledgeBase.workspace_id == workspace_id,
                    KnowledgeBase.id.in_(knowledge_base_ids),
                    KnowledgeBase.status == "active",
                    KnowledgeBase.deleted_at.is_(None),
                )
            )
        ).all()
    )
    return knowledge_bases if len(knowledge_bases) == len(knowledge_base_ids) else None


def query_embedding_is_authorized(
    knowledge_bases: Sequence[KnowledgeBase],
    settings: Settings,
) -> bool:
    return all(
        embedding_provider_is_authorized(
            knowledge_base.provider,
            settings.embedding_ollama_url,
            knowledge_base.external_embedding_authorized,
        )
        for knowledge_base in knowledge_bases
    )


async def external_content_is_authorized(
    session: AsyncSession,
    workspace_id: UUID,
    evidence: Sequence[dict[str, object]],
) -> bool:
    storage_object_ids: set[UUID] = set()
    all_sources_identified = True
    for item in evidence:
        source_value = item.get("source")
        if not isinstance(source_value, dict):
            all_sources_identified = False
            continue
        source_metadata = cast(dict[str, object], source_value)
        storage_object_id = source_metadata.get("storage_object_id")
        if not isinstance(storage_object_id, str):
            all_sources_identified = False
            continue
        try:
            storage_object_ids.add(UUID(storage_object_id))
        except ValueError:
            all_sources_identified = False
    if not all_sources_identified or not storage_object_ids:
        return False

    source_objects = list(
        (
            await session.scalars(
                select(StorageObject).where(
                    StorageObject.workspace_id == workspace_id,
                    StorageObject.id.in_(storage_object_ids),
                )
            )
        ).all()
    )
    return len(source_objects) == len(storage_object_ids) and all(
        source_object.metadata_.get("external_llm_allowed") is True
        for source_object in source_objects
    )
