from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException, Request
from fastapi.routing import APIRoute
from platform_api.api.v1.endpoints import monitoring
from platform_api.api.v1.router import router
from platform_api.core.auth import Principal, require_platform_admin
from platform_api.core.workspace_context import get_workspace_context
from platform_api.monitoring.backends import (
    MonitoringBackends,
    MonitoringBackendUnavailable,
)
from platform_shared import Settings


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
