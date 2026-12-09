import io
import json
import logging

from platform_shared.logging import (
    PlatformFormatter,
    configure_logging,
    request_correlation_id,
    request_workspace_id,
)


def test_json_logs_include_context_and_redact_credentials() -> None:
    formatter = PlatformFormatter(
        "platform-api", "testing", json_mode=True, secrets=("private-password",)
    )
    token = request_correlation_id.set("request-123")
    workspace_token = request_workspace_id.set("workspace-456")
    try:
        record = logging.LogRecord(
            "platform_api", logging.ERROR, __file__, 1, "failed for %s", ("private-password",), None
        )
        payload = json.loads(formatter.format(record))
    finally:
        request_correlation_id.reset(token)
        request_workspace_id.reset(workspace_token)

    assert payload["service"] == "platform-api"
    assert payload["environment"] == "testing"
    assert payload["correlation_id"] == "request-123"
    assert payload["workspace_id"] == "workspace-456"
    assert payload["message"] == "failed for [REDACTED]"


def test_development_logs_include_utc_timestamp() -> None:
    formatter = PlatformFormatter("platform-api", "development", json_mode=False)
    record = logging.LogRecord("platform_api", logging.INFO, __file__, 1, "started", (), None)
    line = formatter.format(record)
    assert "+00:00 INFO platform-api development" in line


def test_default_logging_service_name_uses_core(monkeypatch) -> None:
    root_logger = logging.getLogger()
    previous_handlers = root_logger.handlers[:]
    previous_level = root_logger.level
    output = io.StringIO()
    monkeypatch.setattr("platform_shared.logging.sys.stdout", output)
    try:
        configure_logging("INFO", "development")
        logging.getLogger("branding-test").info("started")
    finally:
        root_logger.handlers = previous_handlers
        root_logger.setLevel(previous_level)

    assert "Core API" in output.getvalue()
