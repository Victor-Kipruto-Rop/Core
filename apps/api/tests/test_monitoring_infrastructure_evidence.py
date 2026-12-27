"""Platform measurements must not turn absent or ambiguous samples into healthy values."""

from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints import monitoring
from platform_api.core.auth import Principal


@pytest.mark.asyncio
async def test_infrastructure_separates_zero_multiple_series_and_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Backend:
        async def prometheus_query(self, query: str) -> list[dict[str, object]]:
            if query == "pg_up":
                return [{"value": [1.0, "0"]}]
            if query == "node_memory_MemTotal_bytes":
                return [{"value": [1.0, "1000"]}, {"value": [1.0, "2000"]}]
            return []

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
    principal = Principal("admin", "user", "admin-subject", "issuer", None, None)
    response = await monitoring.platform_infrastructure(request, principal)
    data = cast(dict[str, object], response["data"])
    metrics = cast(dict[str, float | None], data["metrics"])
    states = cast(dict[str, str], data["metric_states"])
    assert data["telemetry_state"] == "partial"
    assert metrics["postgres_up"] == 0
    assert metrics["redis_up"] is None
    assert metrics["memory_total_bytes"] is None
    assert states["redis_up"] == "no_series"
    assert states["memory_total_bytes"] == "multiple_series"


@pytest.mark.asyncio
async def test_slo_distinguishes_absent_requests_from_partial_measurements(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Backend:
        async def prometheus_query(self, query: str) -> list[dict[str, object]]:
            if "[1h]" in query or query.startswith("histogram_quantile"):
                return []
            if " / " in query:
                return [{"value": [1.0, "0.999"]}]
            return [{"value": [1.0, "160"]}]

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
    principal = Principal("admin", "user", "admin-subject", "issuer", None, None)
    missing = cast(
        dict[str, object], (await monitoring.platform_slo(request, "1h", principal))["data"]
    )
    partial = cast(
        dict[str, object], (await monitoring.platform_slo(request, "24h", principal))["data"]
    )
    assert missing["telemetry_state"] == "no_request_series"
    assert partial["telemetry_state"] == "partial"
    assert partial["request_count"] == 160
