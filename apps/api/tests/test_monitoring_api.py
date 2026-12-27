from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException, Request
from fastapi.routing import APIRoute
from platform_api.api.v1.endpoints import monitoring
from platform_api.api.v1.router import router
from platform_api.core.auth import Principal, require_platform_admin
from platform_api.core.workspace_context import WorkspaceContext, get_workspace_context
from platform_api.monitoring.backends import (
    MonitoringBackends,
    MonitoringBackendUnavailable,
)
from platform_shared import Settings
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_monitoring_clients_parse_backend_responses_and_bound_queries() -> None:
    seen_requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        if request.url.path == "/api/v1/query":
            return httpx.Response(
                200,
                json={
                    "status": "success",
                    "data": {
                        "result": [
                            {
                                "metric": {"job": "data-platform-api"},
                                "value": ["123", "1"],
                            }
                        ]
                    },
                },
            )
        return httpx.Response(
            200,
            json={
                "status": "success",
                "data": {
                    "result": [
                        {
                            "values": [["123000000000", '{"level":"ERROR"}']],
                        }
                    ]
                },
            },
        )

    settings = Settings(
        prometheus_url="http://prometheus:9090",
        loki_url="http://loki:3100",
    )
    backend = MonitoringBackends(settings, transport=httpx.MockTransport(handler))

    prometheus_result = await backend.prometheus_query("up")
    log_result = await backend.loki_query(
        '{service_name="data-platform-api"} | workspace_id="workspace-id"',
        100,
        200,
        25,
    )

    assert prometheus_result[0]["metric"] == {"job": "data-platform-api"}
    assert log_result == [("123000000000", '{"level":"ERROR"}')]
    assert seen_requests[1].url.params["limit"] == "25"
    assert seen_requests[1].url.params["direction"] == "backward"
    query = seen_requests[1].url.params["query"]
    assert 'workspace_id="workspace-id"' in query
    assert "| json" not in query


@pytest.mark.asyncio
async def test_platform_services_parses_prometheus_numeric_timestamps(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Backend:
        async def prometheus_query(self, _query: str) -> list[dict[str, object]]:
            return [
                {
                    "metric": {"job": "api", "instance": "api:9100"},
                    "value": [123.0, "1"],
                }
            ]

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )
    principal = Principal("admin", "user", "admin-subject", "issuer", None, None)

    response = await monitoring.platform_services(request, principal)

    assert response["data"]["services"] == [{"name": "api", "instance": "api:9100", "state": "up"}]


@pytest.mark.asyncio
async def test_platform_infrastructure_reports_available_and_unknown_metrics(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Backend:
        def __init__(self) -> None:
            self.values = iter(next(responses))

        async def prometheus_query(self, _query: str) -> list[dict[str, object]]:
            value = next(self.values)
            if value is None:
                return []
            return [{"value": ["123", value]}]

    responses = iter(
        [
            ["1000", "250", "0.25", "1", "1", "4"],
            [None, None, None, None, None, None],
        ]
    )
    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )
    principal = Principal("admin", "user", "admin-subject", "issuer", None, None)

    available = await monitoring.platform_infrastructure(request, principal)
    unknown = await monitoring.platform_infrastructure(request, principal)

    assert available["data"]["telemetry_state"] == "available"
    assert available["data"]["metrics"]["memory_total_bytes"] == 1000.0
    assert available["data"]["metrics"]["containers"] == 4.0
    assert unknown["data"]["telemetry_state"] == "unknown"
    assert all(value is None for value in unknown["data"]["metrics"].values())


@pytest.mark.asyncio
async def test_platform_slo_distinguishes_measured_and_insufficient_samples(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    responses = iter(
        [
            [
                [{"value": ["123", "0.998"]}],
                [{"value": ["123", "1.2"]}],
                [{"value": ["123", "200"]}],
            ],
            [[], [], []],
            [[], [], [{"value": ["123", "10"]}]],
        ]
    )

    class Backend:
        def __init__(self) -> None:
            self.responses = iter(next(responses))

        async def prometheus_query(self, _query: str) -> list[dict[str, object]]:
            return next(self.responses)

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )
    principal = Principal("admin", "user", "admin-subject", "issuer", None, None)

    measured = await monitoring.platform_slo(request, "1h", principal)
    no_series = await monitoring.platform_slo(request, "1h", principal)
    insufficient = await monitoring.platform_slo(request, "1h", principal)

    assert measured["data"]["telemetry_state"] == "measured"
    assert measured["data"]["availability"]["measured"] == 0.998
    assert measured["data"]["availability"]["met"] is False
    assert measured["data"]["latency_p95"]["met"] is False
    assert no_series["data"]["telemetry_state"] == "no_request_series"
    assert no_series["data"]["availability"]["measured"] is None
    assert insufficient["data"]["telemetry_state"] == "insufficient_samples"
    assert insufficient["data"]["availability"]["measured"] is None


@pytest.mark.asyncio
async def test_workspace_summary_aggregates_status_and_metric_rows() -> None:
    workspace_id = uuid4()

    def result(
        *,
        rows: list[object] | None = None,
        one: tuple[object, ...] | None = None,
        scalar: int | None = None,
    ) -> SimpleNamespace:
        return SimpleNamespace(
            all=Mock(return_value=rows or []),
            one=Mock(return_value=one),
            scalar_one=Mock(return_value=scalar),
        )

    results = [
        result(rows=[("succeeded", 2), ("failed", 1), ("running", 1)]),
        result(rows=[("completed", 3), ("failed", 1)]),
        result(rows=[("succeeded", 2)]),
        result(one=(100, 90, 10, 250.0, 2)),
        result(one=(80, 4, 3)),
        result(one=(100, 95, 5, 2, 95, 5)),
        result(one=(3, 4096)),
        result(scalar=2),
        result(scalar=7),
        result(scalar=1),
    ]
    session = cast(
        AsyncSession,
        SimpleNamespace(execute=AsyncMock(side_effect=results)),
    )
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "summary-test"},
        }
    )

    response = await monitoring.workspace_summary(
        workspace_id,
        request,
        "24h",
        cast(WorkspaceContext, SimpleNamespace()),
        session,
    )

    assert response["data"]["pipeline"]["run_count"] == 4
    assert response["data"]["pipeline"]["runs_with_metrics"] == 2
    assert response["data"]["pipeline"]["success_rate"] == pytest.approx(2 / 3)
    assert response["data"]["pipeline"]["average_execution_ms"] == 250.0
    assert response["data"]["ingestion"]["batches_written"] == 4
    assert response["data"]["processing"]["quarantined_records"] == 5
    assert response["data"]["storage"]["catalogued_bytes"] == 4096
    assert response["data"]["catalog"] == {
        "datasets": 2,
        "classified_fields": 7,
        "schema_changes": 1,
    }


@pytest.mark.asyncio
async def test_workspace_services_and_pipeline_monitoring_serialize_optional_times() -> None:
    workspace_id = uuid4()
    now = datetime.now(UTC)
    source = SimpleNamespace(
        id=uuid4(),
        name="Orders",
        status="configured",
        last_connection_test_at=now,
        last_successful_sync_at=None,
    )
    connection = SimpleNamespace(
        id=uuid4(),
        name="Archive",
        status="configured",
        last_tested_at=None,
        health_status="unavailable",
    )
    service_results = [
        SimpleNamespace(scalars=Mock(return_value=[source])),
        SimpleNamespace(scalars=Mock(return_value=[connection])),
    ]
    run = SimpleNamespace(
        id=uuid4(),
        pipeline_id=uuid4(),
        status="failed",
        trigger_type="manual",
        created_at=now,
        started_at=None,
        completed_at=None,
        duration_ms=None,
        records_extracted=4,
        records_processed=3,
        records_failed=1,
    )
    pipeline_result = SimpleNamespace(all=Mock(return_value=[(run, "Orders pipeline", None)]))
    session = cast(
        AsyncSession,
        SimpleNamespace(
            execute=AsyncMock(side_effect=[*service_results, pipeline_result]),
        ),
    )
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "service-test"},
        }
    )
    ctx = cast(WorkspaceContext, SimpleNamespace())

    services = await monitoring.workspace_services(workspace_id, request, ctx, session)
    pipelines = await monitoring.workspace_pipeline_monitoring(
        workspace_id, request, "1h", 10, ctx, session
    )

    assert services["data"]["services"][0]["health"] == "recently_checked"
    assert services["data"]["services"][1]["health"] == "unknown"
    assert pipelines["data"][0]["pipeline_name"] == "Orders pipeline"
    assert pipelines["data"][0]["started_at"] is None
    assert pipelines["data"][0]["records_failed"] == 1


@pytest.mark.asyncio
async def test_workspace_traces_reports_tempo_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    traces = [
        {
            "traceID": "a" * 32,
            "rootServiceName": "api",
            "rootTraceName": "request",
            "startTimeUnixNano": "123456789",
            "durationMs": 30,
        }
    ]

    class Backend:
        async def tempo_search(
            self,
            _workspace_id: str,
            _start_unix: int,
            _end_unix: int,
            _limit: int,
        ) -> list[dict[str, object]]:
            return traces

    monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: Backend())
    monkeypatch.setattr(monitoring, "get_settings", lambda: SimpleNamespace())
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "trace-test"},
        }
    )

    response = await monitoring.workspace_traces(
        uuid4(),
        request,
        period="6h",
        limit=10,
        _context=SimpleNamespace(),
    )

    assert response["data"] == traces
    assert response["meta"]["telemetry_state"] == "available"


@pytest.mark.asyncio
async def test_workspace_log_query_is_scoped_and_rejects_unsafe_correlation_ids(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace_id = uuid4()
    captured: dict[str, object] = {}

    class CapturingBackend:
        async def loki_query(
            self,
            query: str,
            start_unix_ns: int,
            end_unix_ns: int,
            limit: int,
        ) -> list[tuple[str, str]]:
            captured.update(
                query=query,
                start=start_unix_ns,
                end=end_unix_ns,
                limit=limit,
            )
            return []

    def backend_factory(
        _settings: object,
        **_options: object,
    ) -> CapturingBackend:
        captured["timeout_seconds"] = _options.get("timeout_seconds")
        return CapturingBackend()

    monkeypatch.setattr(monitoring, "MonitoringBackends", backend_factory)
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )
    context = SimpleNamespace()
    response = await monitoring.workspace_logs(
        workspace_id,
        request,
        period="6h",
        severity="ERROR",
        correlation_id="request:123",
        limit=10,
        _context=context,
    )

    assert f'workspace_id="{workspace_id}"' in captured["query"]
    assert captured["timeout_seconds"] == 10.0
    assert "| json" not in captured["query"]
    assert 'level="ERROR"' in captured["query"]
    assert ' | correlation_id="request:123"' in captured["query"]
    assert response["data"] == []

    with pytest.raises(HTTPException) as error:
        await monitoring.workspace_logs(
            workspace_id,
            request,
            period="6h",
            severity=None,
            correlation_id='bad" |',
            limit=10,
            _context=context,
        )
    assert error.value.status_code == 422


@pytest.mark.asyncio
async def test_workspace_logs_reports_loki_unavailability(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class UnavailableBackend:
        async def loki_query(
            self,
            _query: str,
            _start_unix_ns: int,
            _end_unix_ns: int,
            _limit: int,
        ) -> list[tuple[str, str]]:
            raise MonitoringBackendUnavailable("Loki")

    monkeypatch.setattr(
        monitoring,
        "MonitoringBackends",
        lambda _settings, **_options: UnavailableBackend(),
    )
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "test-request"},
        }
    )

    with pytest.raises(HTTPException) as error:
        await monitoring.workspace_logs(
            uuid4(),
            request,
            period="24h",
            severity=None,
            correlation_id=None,
            limit=100,
            _context=SimpleNamespace(),
        )

    assert error.value.status_code == 503
    assert error.value.detail == "Loki monitoring backend is unavailable"


@pytest.mark.asyncio
async def test_platform_admin_requires_a_configured_user_subject(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "platform_api.core.auth.get_settings",
        lambda: SimpleNamespace(platform_admin_subjects=["admin-subject"]),
    )
    admin = Principal("admin", "user", "admin-subject", "issuer", None, None)
    tenant = Principal("tenant", "user", "tenant-subject", "issuer", None, None)
    api_key = Principal("key", "api_key", "admin-subject", None, None, None)

    assert await require_platform_admin(admin) is admin
    for principal in (tenant, api_key):
        with pytest.raises(HTTPException) as error:
            await require_platform_admin(principal)
        assert error.value.status_code == 403


def test_monitoring_routes_apply_workspace_and_platform_admin_boundaries() -> None:
    def dependency_calls(dependant: object) -> set[object]:
        calls = {getattr(dependant, "call", None)}
        for child in getattr(dependant, "dependencies", []):
            calls.update(dependency_calls(child))
        return calls

    routes = [route for route in router.routes if isinstance(route, APIRoute)]
    workspace_routes = [
        route for route in routes if "/workspaces/{workspace_id}/monitoring/" in route.path
    ]
    platform_routes = [route for route in routes if "/monitoring/platform/" in route.path]

    assert workspace_routes
    assert platform_routes
    for route in workspace_routes:
        assert get_workspace_context in dependency_calls(route.dependant), route.path
    for route in platform_routes:
        assert require_platform_admin in dependency_calls(route.dependant), route.path
