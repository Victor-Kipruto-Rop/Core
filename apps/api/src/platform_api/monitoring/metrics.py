import logging
import threading
from time import perf_counter
from wsgiref.simple_server import WSGIServer

from platform_shared.logging import request_workspace_id
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    PlatformCollector,
    ProcessCollector,
    generate_latest,
    start_http_server,
)
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("platform_api.monitoring.metrics")
REGISTRY = CollectorRegistry(auto_describe=True)
ProcessCollector(registry=REGISTRY)
PlatformCollector(registry=REGISTRY)

HTTP_REQUESTS = Counter(
    "core_http_requests",
    "Completed API requests",
    ("method", "route", "status"),
    registry=REGISTRY,
)
HTTP_REQUEST_DURATION = Histogram(
    "core_http_request_duration_seconds",
    "API request duration in seconds",
    ("method", "route"),
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
    registry=REGISTRY,
)
HTTP_ACTIVE_REQUESTS = Gauge(
    "core_http_active_requests",
    "Number of requests currently handled by the API",
    registry=REGISTRY,
)
CELERY_TASKS = Counter(
    "core_celery_tasks",
    "Completed Celery tasks",
    ("task", "state"),
    registry=REGISTRY,
)
CELERY_TASK_DURATION = Histogram(
    "core_celery_task_duration_seconds",
    "Celery task execution duration in seconds",
    ("task",),
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300),
    registry=REGISTRY,
)
CELERY_ACTIVE_TASKS = Gauge(
    "core_celery_active_tasks",
    "Number of Celery tasks currently executing",
    registry=REGISTRY,
)
TELEMETRY_EXPORT_FAILURES = Counter(
    "core_telemetry_export_failures",
    "Telemetry dropped because export failed or its bounded queue filled",
    ("signal", "reason"),
    registry=REGISTRY,
)

_METHODS = frozenset({"GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"})
_CELERY_TASKS = frozenset(
    {
        "connectivity_diagnostic",
        "execute_pipeline_run",
        "process_due_schedules",
        "publish_outbox",
        "refresh_monitoring_alerts",
    }
)

type MetricsServer = tuple[WSGIServer, threading.Thread]


def bounded_method(method: object) -> str:
    value = str(method).upper()
    return value if value in _METHODS else "OTHER"


def bounded_route(scope: Scope) -> str:
    route = scope.get("route")
    path = getattr(route, "path", "unmatched")
    return path if isinstance(path, str) else "unmatched"


def bounded_task_name(task_name: object) -> str:
    name = str(task_name).rsplit(".", maxsplit=1)[-1]
    return name if name in _CELERY_TASKS else "other"


def bounded_task_state(state: object) -> str:
    value = str(state).upper()
    return value if value in {"SUCCESS", "FAILURE", "RETRY", "REVOKED"} else "OTHER"


class RequestMetricsMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = bounded_method(scope.get("method"))
        start = perf_counter()
        status = 500
        workspace_token = request_workspace_id.set(None)
        HTTP_ACTIVE_REQUESTS.inc()

        async def record_response(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status_value = message.get("status")
                if isinstance(status_value, int):
                    status = status_value
            await send(message)

        try:
            await self.app(scope, receive, record_response)
        finally:
            route = bounded_route(scope)
            HTTP_REQUESTS.labels(method, route, str(status)).inc()
            HTTP_REQUEST_DURATION.labels(method, route).observe(perf_counter() - start)
            HTTP_ACTIVE_REQUESTS.dec()
            request_workspace_id.reset(workspace_token)


def metrics_content() -> tuple[bytes, str]:
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST


def start_metrics_server(host: str, port: int) -> MetricsServer:
    return start_http_server(port, addr=host, registry=REGISTRY)


def record_celery_task(task_name: object, state: object, runtime: float | None) -> None:
    task = bounded_task_name(task_name)
    CELERY_TASKS.labels(task, bounded_task_state(state)).inc()
    if runtime is not None and runtime >= 0:
        CELERY_TASK_DURATION.labels(task).observe(runtime)
