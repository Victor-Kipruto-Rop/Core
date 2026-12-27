from collections.abc import AsyncIterator
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from platform_api import main
from platform_api.api.v1.endpoints import contact
from platform_api.database.session import get_db_session
from platform_api.models.contact import ContactInquiry
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.fixture
async def contact_client(
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[tuple[AsyncClient, SimpleNamespace]]:
    session = SimpleNamespace(add=Mock(), commit=AsyncMock())

    async def override_session() -> AsyncIterator[AsyncSession]:
        yield cast(AsyncSession, session)

    monkeypatch.setattr(contact, "_rate_limit", AsyncMock())
    monkeypatch.setattr(contact, "notify_contact", AsyncMock())
    monkeypatch.setattr(
        contact,
        "get_settings",
        lambda: SimpleNamespace(contact_support_email="support@example.com"),
    )
    app = main.create_app()
    app.dependency_overrides[get_db_session] = override_session
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        yield client, session
    app.dependency_overrides.clear()


def payload() -> dict[str, str]:
    return {
        "first_name": " Ada ",
        "last_name": " Lovelace ",
        "email": "ada@example.com",
        "company": " Example ",
        "subject": "Technical support",
        "message": " Help with Core. ",
        "website": "",
    }


async def test_contact_persists_before_notification(
    contact_client: tuple[AsyncClient, SimpleNamespace],
) -> None:
    client, session = contact_client
    response = await client.post("/api/v1/contact", json=payload())
    assert response.status_code == 201
    stored = session.add.call_args.args[0]
    assert isinstance(stored, ContactInquiry)
    assert stored.first_name == "Ada"
    assert stored.message == "Help with Core."
    assert stored.status == "Received"
    assert response.json()["data"]["reference"] == stored.reference
    session.commit.assert_awaited_once()


@pytest.mark.parametrize(
    "change",
    [
        {"first_name": "   "},
        {"email": "invalid"},
        {"subject": "Unsupported"},
        {"message": "x" * 2001},
        {"website": "https://spam.example"},
    ],
)
async def test_contact_rejects_invalid_input(
    contact_client: tuple[AsyncClient, SimpleNamespace], change: dict[str, str]
) -> None:
    client, session = contact_client
    response = await client.post("/api/v1/contact", json={**payload(), **change})
    assert response.status_code == 422
    session.commit.assert_not_awaited()


async def test_contact_rate_limit_blocks_submission(
    contact_client: tuple[AsyncClient, SimpleNamespace], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, session = contact_client
    monkeypatch.setattr(
        contact, "_rate_limit", AsyncMock(side_effect=HTTPException(status_code=429))
    )
    response = await client.post("/api/v1/contact", json=payload())
    assert response.status_code == 429
    session.commit.assert_not_awaited()


async def test_contact_rejects_large_body(
    contact_client: tuple[AsyncClient, SimpleNamespace],
) -> None:
    client, session = contact_client
    response = await client.post(
        "/api/v1/contact", content=b"x" * 8193, headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 413
    session.commit.assert_not_awaited()


async def test_contact_requires_support_recipient(
    contact_client: tuple[AsyncClient, SimpleNamespace], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, session = contact_client
    monkeypatch.setattr(
        contact, "get_settings", lambda: SimpleNamespace(contact_support_email=None)
    )
    response = await client.post("/api/v1/contact", json=payload())
    assert response.status_code == 503
    session.commit.assert_not_awaited()


async def test_mail_failure_does_not_raise_after_persistence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    inquiry = ContactInquiry(
        id=uuid4(),
        reference="CORE-123456789ABC",
        first_name="Ada",
        last_name="Lovelace",
        email="ada@example.com",
        company=None,
        subject="Feedback",
        message="Hello",
        status="Received",
        created_at=datetime.now(UTC),
    )
    monkeypatch.setattr(
        contact,
        "get_settings",
        lambda: SimpleNamespace(
            contact_support_email="support@example.com", smtp_from="core@example.com"
        ),
    )
    send = Mock(side_effect=OSError("SMTP unavailable"))
    monkeypatch.setattr(contact, "send_smtp", send)
    await contact.notify_contact(inquiry)
    assert send.call_count == 2
