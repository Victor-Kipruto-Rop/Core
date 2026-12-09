import json
import logging
import sys
from collections.abc import Iterable
from contextvars import ContextVar
from datetime import UTC, datetime

from .branding import BRAND

request_correlation_id: ContextVar[str | None] = ContextVar("request_correlation_id", default=None)
request_workspace_id: ContextVar[str | None] = ContextVar("request_workspace_id", default=None)


class PlatformFormatter(logging.Formatter):
    def __init__(
        self,
        app_name: str,
        app_env: str,
        *,
        json_mode: bool,
        secrets: Iterable[str] = (),
    ) -> None:
        super().__init__()
        self.app_name = app_name
        self.app_env = app_env
        self.json_mode = json_mode
        self.secrets = tuple(secret for secret in secrets if len(secret) >= 4)

    def _redact(self, value: str) -> str:
        for secret in self.secrets:
            value = value.replace(secret, "[REDACTED]")
        return value

    def format(self, record: logging.LogRecord) -> str:
        timestamp = datetime.now(UTC).isoformat()
        correlation_id = getattr(record, "correlation_id", None) or request_correlation_id.get()
        workspace_id = request_workspace_id.get()
        message = self._redact(record.getMessage())
        exception = self._redact(self.formatException(record.exc_info)) if record.exc_info else None
        if self.json_mode:
            payload: dict[str, str] = {
                "timestamp": timestamp,
                "level": record.levelname,
                "service": self.app_name,
                "environment": self.app_env,
                "logger": record.name,
                "message": message,
            }
            if correlation_id:
                payload["correlation_id"] = correlation_id
            if workspace_id:
                payload["workspace_id"] = workspace_id
            if exception:
                payload["exception"] = exception
            return json.dumps(payload)
        prefix = f"{timestamp} {record.levelname} {self.app_name} {self.app_env}"
        if correlation_id:
            prefix += f" correlation_id={correlation_id}"
        if workspace_id:
            prefix += f" workspace_id={workspace_id}"
        return f"{prefix} {record.name}: {message}" + (f"\n{exception}" if exception else "")


def configure_logging(
    level: str,
    app_env: str,
    app_name: str = f"{BRAND.name} API",
    secrets: Iterable[str] = (),
) -> None:
    root = logging.getLogger()
    root.handlers.clear()
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        PlatformFormatter(app_name, app_env, json_mode=app_env != "development", secrets=secrets)
    )
    root.addHandler(handler)
    root.setLevel(level.upper())
