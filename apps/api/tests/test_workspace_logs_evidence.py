"""Verify the workspace scope and filters on returned structured log evidence."""

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints import monitoring


@pytest.mark.asyncio
async def test_workspace_logs_returns_only_verified_structured_entries(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()

    class Backend:
        async def loki_query(
            self, _query: str, start: int, _end: int, _limit: int
        ) -> list[tuple[str, str]]:
            timestamp = str(start + 1000)

            def entry(workspace: str, correlation: str) -> str:
                return json.dumps(
                    {
                        "workspace_id": workspace,
                        "correlation_id": correlation,
                        "level": "WARNING",
                        "message": "Synthetic logged event",
                    }
                )

            return [
                (timestamp, entry(str(workspace_id), "fixture:1")),
                (timestamp, entry(str(workspace_id), "fixture:10")),
                (timestamp, entry(str(uuid4()), "fixture:1")),
                ("invalid", entry(str(workspace_id), "fixture:1")),
            ]

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda *_a, **_k: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
    response = await monitoring.workspace_logs(
        workspace_id, request, "1h", "WARN", "fixture:1", 20, SimpleNamespace()
    )
    assert response["meta"]["telemetry_state"] == "partial"
    assert [row["correlation_id"] for row in response["data"]] == ["fixture:1"]
    assert response["data"][0]["level"] == "WARN"
