from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import cast

import httpx
import pytest
from fastapi import HTTPException, Request, Response
from platform_api.api.v1.endpoints import status
from platform_api.monitoring.backends import MonitoringBackends
from platform_shared import Settings


def _request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/status/summary",
            "headers": [],
            "state": {"correlation_id": "public-status-test"},
        }
    )


def _vector(value: float, timestamp: float = 1_765_000_000) -> list[dict[str, object]]:
    return [{"value": [timestamp, str(value)]}]


def _install_summary_backend(
    monkeypatch: pytest.MonkeyPatch,
    *,
    service_availability: float = 1,
    sample_age: float = 15,
    request_count: float = 1000,
) -> None:
    values = {
        status._API_UP_QUERY: _vector(service_availability),
        status._API_SAMPLE_AGE_QUERY: _vector(sample_age),
        status._API_SAMPLE_TIMESTAMP_QUERY: _vector(1_765_000_000),
        status._error_rate_query("24h"): _vector(0.999),
        status._latency_query("24h", 0.5): _vector(0.12),
        status._latency_query("24h", 0.95): _vector(0.8),
        "sum(increase(core_http_requests_total[24h]))": _vector(request_count),
    }

    class Backend:
        async def prometheus_query(self, query: str) -> list[dict[str, object]]:
            return values[query]

    monkeypatch.setattr(status, "get_settings", lambda: SimpleNamespace())
    monkeypatch.setattr(status, "MonitoringBackends", lambda _settings: Backend())


def _core_api_service(data: dict[str, object]) -> dict[str, object]:
    services = cast(list[dict[str, object]], data["services"])
    return next(service for service in services if service["slug"] == "core-api")


@pytest.mark.asyncio
async def test_public_status_reports_partial_coverage_and_real_api_measurements(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_summary_backend(monkeypatch)
    response = Response()

    result = await status.public_status_summary(_request(), response, "24h")
    data = cast(dict[str, object], result["data"])
    services = cast(list[dict[str, object]], data["services"])
    performance = cast(dict[str, object], data["performance"])

    assert cast(dict[str, object], data["overall"])["status"] == "unknown"
    assert data["limitations"]
    assert [service["name"] for service in services] == [
        "Public website",
        "Core dashboard",
        "Core API",
        "Authentication",
        "Data ingestion",
        "Pipeline execution",
        "Workflow orchestration",
    ]
    assert _core_api_service(data) == {
        **status._API_SERVICE,
        "status": "operational",
        "monitoring_state": "fresh",
        "last_updated": "2025-12-06T05:46:40+00:00",
    }
    unmonitored_services = [service for service in services if service["slug"] != "core-api"]
    assert all(service["status"] == "unknown" for service in unmonitored_services)
    assert all(service["monitoring_state"] == "unavailable" for service in unmonitored_services)
    assert all(service["last_updated"] is None for service in unmonitored_services)
    assert performance["state"] == "measured"
    assert performance["success_rate"] == 0.999
    assert performance["median_response_time_ms"] == 120
    assert performance["p95_response_time_ms"] == 800
    assert "request_count" not in performance
    assert "api:9100" not in repr(result)
    assert response.headers["Cache-Control"].startswith("public, max-age=15")


@pytest.mark.asyncio
async def test_stale_monitoring_never_reports_operational(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_summary_backend(monkeypatch, sample_age=300)

    result = await status.public_status_summary(_request(), Response(), "24h")
    data = cast(dict[str, object], result["data"])
    service = _core_api_service(data)

    assert service["status"] == "unknown"
    assert service["monitoring_state"] == "stale"
    assert cast(dict[str, object], data["overall"])["status"] == "unknown"


@pytest.mark.asyncio
async def test_confirmed_api_outage_is_reported_without_internal_target_details(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_summary_backend(monkeypatch, service_availability=0)

    result = await status.public_status_summary(_request(), Response(), "24h")
    data = cast(dict[str, object], result["data"])
    service = _core_api_service(data)

    assert service["status"] == "major_outage"
    assert cast(dict[str, object], data["overall"])["status"] == "major_outage"
    assert "instance" not in repr(result)


@pytest.mark.asyncio
async def test_insufficient_request_samples_do_not_publish_performance_percentages(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_summary_backend(monkeypatch, request_count=99)

    result = await status.public_status_summary(_request(), Response(), "24h")
    performance = cast(dict[str, object], cast(dict[str, object], result["data"])["performance"])

    assert performance["state"] == "insufficient_samples"
    assert performance["success_rate"] is None
    assert performance["median_response_time_ms"] is None
    assert performance["p95_response_time_ms"] is None


@pytest.mark.asyncio
async def test_uptime_history_omits_missing_days_and_marks_incomplete_coverage(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime.now(UTC)
    complete_day = (now - timedelta(days=2)).timestamp()
    incomplete_day = (now - timedelta(days=1)).timestamp()

    class Backend:
        async def prometheus_query_range(
            self,
            query: str,
            _start: int,
            _end: int,
            _step: int,
        ) -> list[dict[str, object]]:
            if "avg_over_time" in query:
                return [
                    {
                        "values": [
                            [str(complete_day), "1"],
                            [str(incomplete_day), "0.5"],
                        ]
                    }
                ]
            return [
                {
                    "values": [
                        [str(complete_day), str(status._EXPECTED_SCRAPES_PER_DAY)],
                        [str(incomplete_day), "100"],
                    ]
                }
            ]

    monkeypatch.setattr(status, "get_settings", lambda: SimpleNamespace())
    monkeypatch.setattr(status, "MonitoringBackends", lambda _settings: Backend())
    response = Response()

    result = await status.public_service_uptime(
        "core-api",
        _request(),
        response,
        "90d",
    )
    data = cast(dict[str, object], result["data"])
    points = cast(list[dict[str, object]], data["points"])

    assert len(points) == 2
    assert points[0]["uptime_percent"] == 100
    assert points[0]["coverage_percent"] == 100
    assert points[1]["uptime_percent"] is None
    assert points[1]["state"] == "incomplete"
    assert data["maintenance_included"] is True
    assert "Missing days are omitted" in cast(str, data["source"])
    assert response.headers["Cache-Control"].startswith("public, max-age=60")


@pytest.mark.asyncio
async def test_unknown_service_slug_is_not_forwarded_to_prometheus() -> None:
    with pytest.raises(HTTPException) as error:
        await status.public_service_uptime(
            "postgres",
            _request(),
            Response(),
            "30d",
        )

    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_prometheus_range_backend_uses_validated_range_parameters() -> None:
    seen_requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        return httpx.Response(
            200,
            json={
                "status": "success",
                "data": {"result": [{"values": [["123", "1"]]}]},
            },
        )

    backend = MonitoringBackends(
        Settings(prometheus_url="http://prometheus:9090"),
        transport=httpx.MockTransport(handler),
    )

    result = await backend.prometheus_query_range(
        'avg(up{job="api"})',
        100,
        200,
        86_400,
    )

    assert result == [{"values": [["123", "1"]]}]
    assert seen_requests[0].url.path == "/api/v1/query_range"
    assert seen_requests[0].url.params["start"] == "100"
    assert seen_requests[0].url.params["end"] == "200"
    assert seen_requests[0].url.params["step"] == "86400"
