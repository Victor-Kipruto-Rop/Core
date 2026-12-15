from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from platform_api import main
from platform_api.api.v1.endpoints import docs_feedback
from platform_api.database.session import get_db_session
from platform_api.models.documentation import DocumentationFeedback
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.fixture
async def feedback_client(
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[tuple[AsyncClient, SimpleNamespace]]:
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())

    async def override_session() -> AsyncIterator[AsyncSession]:
        yield cast(AsyncSession, session)

    monkeypatch.setattr(
        docs_feedback,
        "_enforce_public_rate_limit",
        AsyncMock(),
    )
    app = main.create_app()
    app.dependency_overrides[get_db_session] = override_session
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        yield client, session
    app.dependency_overrides.clear()


async def test_public_feedback_is_persisted_without_user_or_network_identity(
    feedback_client: tuple[AsyncClient, SimpleNamespace],
) -> None:
    client, session = feedback_client
    response = await client.post(
        "/public/docs/feedback",
        headers={"X-Correlation-ID": "docs-feedback-test"},
        json={
            "page_slug": "data-sources/connectors",
            "page_version": "0.1.0",
            "helpful": True,
        },
    )

    assert response.status_code == 201
    stored = session.add.call_args.args[0]
    assert isinstance(stored, DocumentationFeedback)
    assert stored.page_slug == "data-sources/connectors"
    assert stored.page_version == "0.1.0"
    assert stored.helpful is True
    assert stored.reasons == []
    assert stored.details is None
    assert "details" not in response.json()["data"]
    assert "127.0.0.1" not in repr(stored)
    assert session.commit.await_count == 1


async def test_negative_feedback_persists_selected_reasons_and_trimmed_details(
    feedback_client: tuple[AsyncClient, SimpleNamespace],
) -> None:
    client, session = feedback_client
    response = await client.post(
        "/public/docs/feedback",
        json={
            "page_slug": "api",
            "page_version": "0.1.0",
            "helpful": False,
            "reasons": ["missing_information", "broken_examples"],
            "details": "  Add a concrete response example.  ",
        },
    )

    assert response.status_code == 201
    stored = session.add.call_args.args[0]
    assert stored.reasons == ["missing_information", "broken_examples"]
    assert stored.details == "Add a concrete response example."
    assert session.commit.await_count == 1


async def test_feedback_rejects_invalid_slugs_and_duplicate_reasons(
    feedback_client: tuple[AsyncClient, SimpleNamespace],
) -> None:
    client, session = feedback_client
    invalid_slug = await client.post(
        "/public/docs/feedback",
        json={
            "page_slug": "../credentials",
            "page_version": "0.1.0",
            "helpful": False,
        },
    )
    duplicate_reason = await client.post(
        "/public/docs/feedback",
        json={
            "page_slug": "api",
            "page_version": "0.1.0",
            "helpful": False,
            "reasons": ["other", "other"],
        },
    )

    assert invalid_slug.status_code == 422
    assert duplicate_reason.status_code == 422
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_feedback_rejects_oversized_request_body(
    feedback_client: tuple[AsyncClient, SimpleNamespace],
) -> None:
    client, session = feedback_client
    response = await client.post(
        "/public/docs/feedback",
        content=b"x" * (docs_feedback._MAX_REQUEST_BYTES + 1),
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 413
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_feedback_rate_limit_stops_persistence(
    feedback_client: tuple[AsyncClient, SimpleNamespace],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session = feedback_client
    monkeypatch.setattr(
        docs_feedback,
        "_enforce_public_rate_limit",
        AsyncMock(side_effect=HTTPException(status_code=429)),
    )
    response = await client.post(
        "/public/docs/feedback",
        json={
            "page_slug": "api",
            "page_version": "0.1.0",
            "helpful": True,
        },
    )

    assert response.status_code == 429
    session.add.assert_not_called()
    session.commit.assert_not_awaited()
