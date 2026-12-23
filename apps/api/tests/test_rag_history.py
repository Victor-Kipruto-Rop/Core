"""Previously saved evidence is checked before returning any generated text."""

from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.rag import RAGRun
from platform_api.rag.history import unavailable_run_ids
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_history_redacts_a_turn_if_any_original_source_is_unavailable() -> None:
    allowed, revoked = uuid4(), uuid4()
    safe, mixed, malformed, empty = uuid4(), uuid4(), uuid4(), uuid4()
    cite = {"citation_id": str(allowed)}
    runs = cast(
        list[RAGRun],
        [
            SimpleNamespace(id=safe, evidence=[cite], citations=[cite]),
            SimpleNamespace(
                id=mixed, evidence=[cite, {"citation_id": str(revoked)}], citations=[cite]
            ),
            SimpleNamespace(id=malformed, evidence=[{"citation_id": "old-invalid"}], citations=[]),
            SimpleNamespace(id=empty, evidence=[], citations=[]),
        ],
    )
    session = AsyncMock()
    session.scalars.return_value = SimpleNamespace(all=lambda: [allowed])
    context = cast(
        WorkspaceContext,
        SimpleNamespace(
            workspace=SimpleNamespace(id=uuid4()),
            membership=SimpleNamespace(user_id=uuid4()),
            permissions={"datasets.read"},
        ),
    )
    assert await unavailable_run_ids(cast(AsyncSession, session), context, runs) == {
        mixed,
        malformed,
    }
    session.scalars.assert_awaited_once()
