"""Verifies the published projection of workspace-scoped Tempo search results."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints import monitoring


@pytest.mark.asyncio
async def test_workspace_trace_summary_drops_unverified_ids_and_raw_attributes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()

    class Backend:
        async def tempo_search(
            self, workspace: str, start: int, end: int, limit: int
        ) -> list[dict[str, object]]:
            assert workspace == str(workspace_id)
            assert end > start
            assert limit == 10
            return [
                {
                    "traceID": "1" * 32,
                    "rootTraceName": "Fixture operation",
                    "durationMs": 0,
                    "startTimeUnixNano": "malformed",
                    "spanSet": {"raw": "not part of the dashboard contract"},
                },
                {"traceID": "invalid", "durationMs": 17},
            ]

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda *_a, **_k: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
    result = await monitoring.workspace_traces(workspace_id, request, "1h", 10, SimpleNamespace())
    assert result["meta"]["telemetry_state"] == "partial"
    assert result["data"] == [
        {
            "traceID": "1" * 32,
            "rootTraceName": "Fixture operation",
            "rootServiceName": None,
            "durationMs": 0,
            "startTimeUnixNano": None,
        }
    ]
