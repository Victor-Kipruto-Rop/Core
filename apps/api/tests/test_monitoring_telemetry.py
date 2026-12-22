import json
import logging

import pytest
from platform_api.monitoring.telemetry import OtlpLogHandler
from platform_shared.logging import request_correlation_id, request_workspace_id


@pytest.mark.parametrize(
    ("level", "expected_level"),
    ((logging.WARNING, "WARN"), (logging.CRITICAL, "FATAL")),
)
def test_otlp_logs_include_workspace_and_severity_metadata(
    monkeypatch: pytest.MonkeyPatch,
    level: int,
    expected_level: str,
) -> None:
    handler = OtlpLogHandler("http://collector.test", "data-platform-api", "test", ())
    exported: list[list[dict[str, object]]] = []
    monkeypatch.setattr(handler, "_export", exported.append)
    workspace_token = request_workspace_id.set("workspace-id")
    correlation_token = request_correlation_id.set("correlation-id")
    try:
        handler.emit(logging.LogRecord("api.test", level, __file__, 1, "acceptance log", (), None))
        handler.queue.join()
    finally:
        handler.close()
        request_workspace_id.reset(workspace_token)
        request_correlation_id.reset(correlation_token)

    record = exported[0][0]
    attributes = {
        attribute["key"]: attribute["value"]["stringValue"] for attribute in record["attributes"]
    }
    assert attributes["workspace_id"] == "workspace-id"
    assert attributes["correlation_id"] == "correlation-id"
    assert attributes["level"] == expected_level
    body = json.loads(record["body"]["stringValue"])
    assert body["workspace_id"] == "workspace-id"


def test_http_span_is_available_in_requests_after_lifespan(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from fastapi.testclient import TestClient
    from opentelemetry import trace
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
    from opentelemetry.sdk.trace.sampling import ALWAYS_ON
    from opentelemetry.trace import SpanKind
    from platform_api import main
    from platform_api.monitoring import telemetry

    exporter = InMemorySpanExporter()
    provider = TracerProvider(sampler=ALWAYS_ON)
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    settings = main.get_settings().model_copy(
        update={"otel_enabled": True, "metrics_enabled": False}
    )
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(main, "configure_api_telemetry", lambda *_args: None)
    monkeypatch.setattr(telemetry, "_tracer_provider", lambda _settings: provider)
    application = main.create_app()

    @application.get("/fixture-workspace")
    async def workspace_request() -> dict[str, str]:
        trace.get_current_span().set_attribute("workspace_id", "fixture-workspace")
        return {"result": "ok"}

    with TestClient(application) as client:
        assert client.get("/fixture-workspace").status_code == 200

    server_spans = [span for span in exporter.get_finished_spans() if span.kind == SpanKind.SERVER]
    assert len(server_spans) == 1
    assert server_spans[0].attributes is not None
    assert server_spans[0].attributes["workspace_id"] == "fixture-workspace"


def test_otlp_export_thread_does_not_feed_its_own_logs_into_the_queue(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import threading

    handler = OtlpLogHandler("http://collector.test", "data-platform-api", "test", ())
    try:
        monkeypatch.setattr(threading, "current_thread", lambda: handler.thread)
        handler.emit(logging.LogRecord("httpx", logging.INFO, __file__, 1, "exported", (), None))
        assert handler.queue.empty()
    finally:
        monkeypatch.undo()
        handler.close()
