from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from platform_api.models.vector import KnowledgeBase
from platform_api.rag.access import (
    external_content_is_authorized,
    load_active_knowledge_bases,
    query_embedding_is_authorized,
)
from platform_shared import Settings
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_load_active_knowledge_bases_requires_every_requested_id() -> None:
    workspace_id = uuid4()
    knowledge_base = cast(KnowledgeBase, SimpleNamespace(id=uuid4()))
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[knowledge_base])))
        ),
    )

    loaded = await load_active_knowledge_bases(session, workspace_id, [knowledge_base.id])
    incomplete_ids = [knowledge_base.id, uuid4()]
    incomplete = await load_active_knowledge_bases(session, workspace_id, incomplete_ids)

    assert loaded == [knowledge_base]
    assert incomplete is None


def test_query_embedding_requires_provider_authorization() -> None:
    knowledge_base = cast(
        KnowledgeBase,
        SimpleNamespace(provider="openai", external_embedding_authorized=False),
    )
    settings = Settings(_env_file=None)

    assert not query_embedding_is_authorized([knowledge_base], settings)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "evidence",
    [
        [{}],
        [{"source": None}],
        [{"source": {"storage_object_id": 42}}],
        [{"source": {"storage_object_id": "not-a-uuid"}}],
    ],
)
async def test_external_content_rejects_unidentified_sources(
    evidence: list[dict[str, object]],
) -> None:
    session = cast(AsyncSession, SimpleNamespace(scalars=AsyncMock()))

    assert not await external_content_is_authorized(session, uuid4(), evidence)
    session.scalars.assert_not_awaited()


@pytest.mark.asyncio
async def test_external_content_requires_workspace_owned_explicit_consent() -> None:
    workspace_id = uuid4()
    storage_object_id = uuid4()
    source_object = SimpleNamespace(metadata_={"external_llm_allowed": True})
    session = cast(
        AsyncSession,
        SimpleNamespace(
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[source_object])))
        ),
    )
    evidence = [
        {"source": {"storage_object_id": str(storage_object_id)}},
        {"source": {"storage_object_id": str(storage_object_id)}},
    ]

    assert await external_content_is_authorized(session, workspace_id, evidence)


@pytest.mark.asyncio
async def test_external_content_rejects_missing_or_denied_storage_objects() -> None:
    workspace_id = uuid4()
    evidence = [{"source": {"storage_object_id": str(uuid4())}}]
    denied_object = SimpleNamespace(metadata_={"external_llm_allowed": False})
    missing_session = cast(
        AsyncSession,
        SimpleNamespace(scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[])))),
    )
    denied_session = cast(
        AsyncSession,
        SimpleNamespace(
            scalars=AsyncMock(return_value=SimpleNamespace(all=Mock(return_value=[denied_object])))
        ),
    )

    assert not await external_content_is_authorized(missing_session, workspace_id, evidence)
    assert not await external_content_is_authorized(denied_session, workspace_id, evidence)
