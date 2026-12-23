"""Offline regression for the common Compose runtime environment contract."""

import os
import re
from pathlib import Path

import pytest
import yaml
from platform_shared import Settings

ROOT = Path(__file__).resolve().parents[2]
EXPRESSION = re.compile(r"^\$\{([A-Z0-9_]+)(?::([-?])(.*))?\}$")


def render_environment(raw: dict[str, object], supplied: dict[str, str]) -> dict[str, str]:
    """Resolve the simple default/required interpolation used by these environment entries."""
    values: dict[str, str] = {}
    for name, raw_value in raw.items():
        value = str(raw_value)
        match = EXPRESSION.fullmatch(value)
        if match is None:
            values[name] = value
            continue
        key, operator, fallback = match.groups()
        selected = supplied.get(key, "")
        if not selected and operator == "?":
            raise ValueError(f"Fixture is missing required setting {key}")
        values[name] = selected or fallback or ""
    return values


def load_settings(environment: dict[str, str]) -> Settings:
    return Settings(
        **{
            key.lower(): value
            for key, value in environment.items()
            if key.lower() in Settings.model_fields
        },
        _env_file=None,
    )


def test_development_and_secure_profile_configuration_matches_all_processes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name in tuple(os.environ):
        if name.lower() in Settings.model_fields:
            monkeypatch.delenv(name)
    base = yaml.safe_load((ROOT / "docker-compose.yml").read_text())
    overlay = yaml.safe_load((ROOT / "docker-compose.distributed.yml").read_text())
    roles = ("api", "worker", "scheduler", "dagster-step-worker")
    common = base["x-core-backend-environment"]
    synthetic = {
        "APP_ENV": "production",
        "POSTGRES_PASSWORD": "fixture-postgres-secret",
        "DATABASE_URL_DOCKER": "postgresql://fixture:fixture-postgres-secret@db.example.invalid/core",
        "REDIS_URL_DOCKER": "rediss://broker.example.invalid/0",
        "API_CORS_ORIGINS": "https://console.example.invalid",
        "API_BASE_URL": "https://api.example.invalid",
        "DASHBOARD_PUBLIC_URL": "https://console.example.invalid",
        "OIDC_ISSUER": "https://id.example.invalid/realms/core",
        "S3_ENDPOINT_URL_DOCKER": "https://storage.example.invalid",
        "S3_ACCESS_KEY": "fixture-storage-user",
        "S3_SECRET_KEY": "fixture-storage-secret",
        "QDRANT_URL_DOCKER": "https://vector.example.invalid",
        "QDRANT_API_KEY": "fixture-vector-token",
        "SMTP_HOST_DOCKER": "smtp.example.invalid",
        "SMTP_PORT": "587",
        "SMTP_USERNAME": "fixture-mailer",
        "SMTP_PASSWORD": "fixture-mail-token",
        "SMTP_FROM": "fixture@example.invalid",
        "SMTP_USE_TLS": "true",
        "API_KEY_DIGEST_SECRET": "a" * 64,
        "CREDENTIAL_ENCRYPTION_PROVIDER": "aws_kms",
        "CREDENTIAL_KMS_KEY_ID": "arn:aws:kms:us-east-1:123456789012:key/fixture",
        "NOTIFICATION_WEBHOOK_ALLOWED_HOSTS": "events.example.invalid",
        "DAGSTER_S3_BUCKET": "fixture-dagster-output",
        "DAGSTER_POSTGRES_SSLMODE": "verify-full",
        "DASHBOARD_REDIS_URL_DOCKER": "rediss://sessions.example.invalid/0",
    }
    for distributed in (False, True):
        for role in roles if distributed else roles[:3]:
            environment = dict(base["services"].get(role, {}).get("environment", {}))
            if distributed and role in overlay["services"]:
                environment.update(overlay["services"][role]["environment"])
            # API and workers must share all settings that are required by Settings, including
            # notification delivery, while distributed mode deliberately overrides raw storage.
            for name, value in common.items():
                if name != "RAW_STORAGE_BACKEND":
                    assert environment[name] == value
            dev = load_settings(
                render_environment(environment, {"DAGSTER_S3_BUCKET": "fixture-step"})
            )
            assert dev.app_env == "development"
            assert dev.resolved_redis_url == "redis://redis:6379/0"
            assert dev.smtp_host == "mailpit"
            secure = load_settings(render_environment(environment, synthetic))
            assert secure.app_env == "production"
            assert secure.orchestration_execution_mode == (
                "distributed" if distributed else "single_host"
            )
            assert secure.resolved_database_url == synthetic["DATABASE_URL_DOCKER"]
            assert secure.resolved_redis_url == synthetic["REDIS_URL_DOCKER"]
            assert secure.qdrant_url == synthetic["QDRANT_URL_DOCKER"]
            assert secure.smtp_use_tls and secure.smtp_username == "fixture-mailer"
            assert secure.notification_webhook_allowed_hosts == ["events.example.invalid"]

    dashboard = base["services"]["dashboard"]["environment"]
    assert render_environment(dashboard, {})["APP_ENV"] == "production"
    configured = render_environment(dashboard, synthetic)
    assert configured["APP_ENV"] == "production"
    assert configured["REDIS_URL"] == "rediss://sessions.example.invalid/0"
