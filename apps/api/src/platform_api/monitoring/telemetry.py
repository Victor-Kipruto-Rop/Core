import logging
import queue
import threading

import httpx
from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.celery import CeleryInstrumentor
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.instrumentation.redis import RedisInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from opentelemetry.instrumentation.utils import suppress_instrumentation
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.trace.sampling import ParentBased, TraceIdRatioBased
from platform_shared import Settings
from platform_shared.logging import (
    PlatformFormatter,
    request_correlation_id,
    request_workspace_id,
)
from sqlalchemy.ext.asyncio import AsyncEngine

from .metrics import TELEMETRY_EXPORT_FAILURES

_logger = logging.getLogger("platform_api.monitoring.telemetry")
_MAX_QUEUED_LOGS = 2048
_BATCH_SIZE = 100
_trace_provider_instance: TracerProvider | None = None
_instrumentors_ready = False
_celery_instrumented = False


class OtlpLogHandler(logging.Handler):
    def __init__(
        self,
        endpoint: str,
        service_name: str,
        app_env: str,
        secrets: tuple[str, ...],
    ) -> None:
        super().__init__()
        self.endpoint = endpoint.rstrip("/")
        if not self.endpoint.endswith("/v1/logs"):
            self.endpoint = f"{self.endpoint}/v1/logs"
        self.service_name = service_name
        self.app_env = app_env
        self.queue: queue.Queue[dict[str, object]] = queue.Queue(maxsize=_MAX_QUEUED_LOGS)
        self.stopping = threading.Event()
        self.setFormatter(
            PlatformFormatter(
                service_name,
                app_env,
                json_mode=True,
                secrets=secrets,
            )
        )
        self.thread = threading.Thread(target=self._run, name="otlp-log-export", daemon=True)
        self.thread.start()

    def emit(self, record: logging.LogRecord) -> None:
        if threading.current_thread() is self.thread:
            return
        span_context = trace.get_current_span().get_span_context()
        severity_text = self._severity_text(record.levelno)
        attributes: list[dict[str, object]] = [
            {"key": "logger.name", "value": {"stringValue": record.name}},
            {"key": "level", "value": {"stringValue": severity_text}},
        ]
        correlation_id = getattr(record, "correlation_id", None) or request_correlation_id.get()
        workspace_id = request_workspace_id.get()
        if correlation_id:
            attributes.append(
                {"key": "correlation_id", "value": {"stringValue": str(correlation_id)}}
            )
        if workspace_id:
            attributes.append({"key": "workspace_id", "value": {"stringValue": workspace_id}})

        log_record: dict[str, object] = {
            "timeUnixNano": str(int(record.created * 1_000_000_000)),
            "severityText": severity_text,
            "severityNumber": self._severity_number(record.levelno),
            "body": {"stringValue": self.format(record)},
            "attributes": attributes,
        }
        if span_context.is_valid:
            log_record["traceId"] = f"{span_context.trace_id:032x}"
            log_record["spanId"] = f"{span_context.span_id:016x}"
        try:
            self.queue.put_nowait(log_record)
        except queue.Full:
            TELEMETRY_EXPORT_FAILURES.labels("logs", "queue_full").inc()

    @staticmethod
    def _severity_number(level: int) -> int:
        if level >= logging.CRITICAL:
            return 21
        if level >= logging.ERROR:
            return 17
        if level >= logging.WARNING:
            return 13
        if level >= logging.INFO:
            return 9
        return 5

    @staticmethod
    def _severity_text(level: int) -> str:
        if level >= logging.CRITICAL:
            return "FATAL"
        if level >= logging.ERROR:
            return "ERROR"
        if level >= logging.WARNING:
            return "WARN"
        if level >= logging.INFO:
            return "INFO"
        if level >= logging.DEBUG:
            return "DEBUG"
        return "TRACE"

    def _run(self) -> None:
        while not self.stopping.is_set() or not self.queue.empty():
            try:
                first = self.queue.get(timeout=0.25)
            except queue.Empty:
                continue
            batch = [first]
            while len(batch) < _BATCH_SIZE:
                try:
                    batch.append(self.queue.get_nowait())
                except queue.Empty:
                    break
            self._export(batch)
            for _ in batch:
                self.queue.task_done()

    def _export(self, records: list[dict[str, object]]) -> None:
        payload: dict[str, object] = {
            "resourceLogs": [
                {
                    "resource": {
                        "attributes": [
                            {
                                "key": "service.name",
                                "value": {"stringValue": self.service_name},
                            },
                            {
                                "key": "deployment.environment.name",
                                "value": {"stringValue": self.app_env},
                            },
                        ]
                    },
                    "scopeLogs": [
                        {
                            "scope": {"name": "platform-api"},
                            "logRecords": records,
                        }
                    ],
                }
            ]
        }
        try:
            with suppress_instrumentation():
                with httpx.Client(timeout=2, follow_redirects=False) as client:
                    response = client.post(self.endpoint, json=payload)
                if response.status_code >= 300:
                    TELEMETRY_EXPORT_FAILURES.labels("logs", "http_error").inc()
        except (httpx.HTTPError, TimeoutError, OSError):
            TELEMETRY_EXPORT_FAILURES.labels("logs", "transport_error").inc()

    def close(self) -> None:
        self.stopping.set()
        self.thread.join(timeout=1)
        super().close()


def _tracer_provider(settings: Settings) -> TracerProvider | None:
    global _trace_provider_instance
    if _trace_provider_instance is not None:
        return _trace_provider_instance
    endpoint = settings.otel_exporter_otlp_endpoint
    if not endpoint:
        _logger.warning("OpenTelemetry is enabled without an OTLP trace endpoint")
        return None

    resource = Resource.create(
        {
            "service.name": settings.otel_service_name,
            "service.version": settings.app_version,
            "deployment.environment.name": settings.app_env,
        }
    )
    provider = TracerProvider(
        resource=resource,
        sampler=ParentBased(TraceIdRatioBased(settings.otel_trace_sample_ratio)),
    )
    provider.add_span_processor(
        BatchSpanProcessor(
            OTLPSpanExporter(endpoint=endpoint, insecure=endpoint.startswith("http://")),
            max_queue_size=_MAX_QUEUED_LOGS,
            max_export_batch_size=512,
            export_timeout_millis=2_000,
        )
    )
    trace.set_tracer_provider(provider)
    _trace_provider_instance = provider
    return provider


def instrument_api_requests(application: FastAPI, settings: Settings) -> None:
    """Install the HTTP span wrapper before the first ASGI lifespan call."""
    if not settings.otel_enabled:
        return
    provider = _tracer_provider(settings)
    if provider is None:
        return
    FastAPIInstrumentor.instrument_app(
        application,
        tracer_provider=provider,
        excluded_urls=r"health(?:/.*)?|docs|openapi\.json",
    )


def configure_api_telemetry(
    settings: Settings,
    engine: AsyncEngine,
    secrets: tuple[str, ...],
) -> OtlpLogHandler | None:
    global _instrumentors_ready
    if not settings.otel_enabled:
        return None
    provider = _tracer_provider(settings)
    if provider is None:
        return None
    if not _instrumentors_ready:
        # These third-party instrumentors type configuration kwargs as Unknown.
        SQLAlchemyInstrumentor().instrument(  # pyright: ignore[reportUnknownMemberType]
            engine=engine.sync_engine,
            tracer_provider=provider,
        )
        HTTPXClientInstrumentor().instrument(  # pyright: ignore[reportUnknownMemberType]
            tracer_provider=provider
        )
        RedisInstrumentor().instrument(  # pyright: ignore[reportUnknownMemberType]
            tracer_provider=provider
        )
        _instrumentors_ready = True

    return configure_otlp_logs(settings, secrets)


def configure_otlp_logs(settings: Settings, secrets: tuple[str, ...]) -> OtlpLogHandler | None:
    if not settings.otel_enabled:
        return None
    logs_endpoint = settings.otel_exporter_otlp_logs_endpoint
    if not logs_endpoint:
        _logger.warning("OpenTelemetry logs are disabled without an OTLP logs endpoint")
        return None
    handler = OtlpLogHandler(
        logs_endpoint,
        settings.otel_service_name,
        settings.app_env,
        secrets,
    )
    logging.getLogger().addHandler(handler)
    return handler


def configure_celery_telemetry(
    settings: Settings,
    secrets: tuple[str, ...],
) -> OtlpLogHandler | None:
    global _celery_instrumented
    if not settings.otel_enabled:
        return None
    provider = _tracer_provider(settings)
    if provider is None:
        return None
    if not _celery_instrumented:
        CeleryInstrumentor().instrument(  # pyright: ignore[reportUnknownMemberType]
            tracer_provider=provider
        )
        _celery_instrumented = True
    return configure_otlp_logs(settings, secrets)


def flush_telemetry() -> None:
    if _trace_provider_instance is not None:
        _trace_provider_instance.force_flush(timeout_millis=2_000)
