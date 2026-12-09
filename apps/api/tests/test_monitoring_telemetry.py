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
