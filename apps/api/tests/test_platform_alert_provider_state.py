from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints import monitoring
from platform_api.core.auth import Principal


@pytest.mark.parametrize(
    ("payload", "expected"),
    [
        (None, (None, None, None)),
        (
            {"state": "unprocessed", "silencedBy": [], "inhibitedBy": [], "mutedBy": []},
            (None, None, None),
        ),
        (
            {"state": "active", "silencedBy": [], "inhibitedBy": [], "mutedBy": []},
            (False, False, False),
        ),
        (
            {
                "state": "suppressed",
                "silencedBy": ["silence"],
                "inhibitedBy": ["rule"],
                "mutedBy": [],
            },
            (True, True, False),
        ),
        (
            {"state": "suppressed", "silencedBy": [], "inhibitedBy": [], "mutedBy": ["interval"]},
            (False, False, True),
        ),
        (
            {"state": "active", "silencedBy": ["contradiction"], "inhibitedBy": [], "mutedBy": []},
            (None, None, None),
        ),
        (
            {"state": "suppressed", "silencedBy": [" "], "inhibitedBy": [], "mutedBy": []},
            (None, None, None),
        ),
    ],
)
def test_alertmanager_provider_state_is_not_inferred_from_core_history(payload, expected) -> None:
    assert monitoring._platform_alert_suppression({"status": payload}) == expected


async def test_platform_alerts_keep_acknowledgment_when_provider_silence_expires(
    monkeypatch,
) -> None:
    now = datetime.now(UTC)
    fingerprint = "aff32"
    alert = {
        "fingerprint": fingerprint,
        "labels": {"alertname": "Fixture"},
        "annotations": {},
        "startsAt": (now - timedelta(minutes=10)).isoformat(),
        "status": {"state": "suppressed", "silencedBy": ["one"], "inhibitedBy": [], "mutedBy": []},
    }
    backend = SimpleNamespace(alertmanager_alerts=AsyncMock(return_value=[alert]))
    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _: backend)
    monkeypatch.setattr(monitoring, "_sync_platform_incidents", AsyncMock())
    latest = [
        SimpleNamespace(
            id=uuid4(),
            alert_fingerprint=fingerprint,
            action="acknowledged",
            note=None,
            created_at=now,
        ),
        SimpleNamespace(
            id=uuid4(),
            alert_fingerprint=fingerprint,
            action="silenced",
            note=None,
            created_at=now - timedelta(minutes=1),
        ),
    ]
    db = SimpleNamespace(
        scalars=AsyncMock(
            side_effect=[SimpleNamespace(all=lambda: latest), SimpleNamespace(all=list)] * 3
        ),
        commit=AsyncMock(),
    )
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
    principal = Principal("fixture", "user", "fixture", None, None, None)

    async def row():
        result = await monitoring.platform_alerts(request, principal, db)
        return result["data"]["active"][0]

    active = await row()
    assert active["acknowledged"] is True and active["silenced"] is True
    alert["status"] = {"state": "active", "silencedBy": [], "inhibitedBy": [], "mutedBy": []}
    expired = await row()
    assert expired["acknowledged"] is True and expired["silenced"] is False
    alert["startsAt"] = (now + timedelta(seconds=1)).isoformat()
    next_episode = await row()
    assert next_episode["acknowledged"] is False and next_episode["silenced"] is False
