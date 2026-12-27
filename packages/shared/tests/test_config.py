import os

import pytest
from platform_shared import Settings
from pydantic import ValidationError


@pytest.fixture(autouse=True)
def isolate_settings_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Production policy tests must not inherit the disposable CI services."""
    fields = set(Settings.model_fields)
    for name in tuple(os.environ):
        if name.lower() in fields:
            monkeypatch.delenv(name)


def test_development_defaults_are_safe(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_HOST", raising=False)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.delenv("DASHBOARD_PUBLIC_URL", raising=False)
    settings = Settings(app_env="development", _env_file=None)
    assert settings.app_env == "development"
    assert settings.app_name == "Core API"
    assert settings.app_description == "API for Core: The Unified Data Platform."
    assert settings.api_port == 8000
    assert settings.dashboard_public_url == "http://localhost:3001"
    assert settings.smtp_host == "mailpit"
    assert settings.smtp_port == 1025
    assert "localhost" in settings.resolved_database_url


def test_database_pool_size_can_disable_pooling_for_async_worker_threads() -> None:
    settings = Settings(database_pool_size=0, _env_file=None)

    assert settings.database_pool_size == 0


def test_rag_provider_defaults_are_disabled_and_empty_compose_values_are_unset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("RAG_LLM_EXTERNAL_AUTHORIZED", raising=False)
    monkeypatch.delenv("RAG_LLM_OPENAI_API_KEY", raising=False)
    settings = Settings(rag_llm_provider="", rag_llm_model="", _env_file=None)

    assert settings.rag_llm_provider is None
    assert settings.rag_llm_model is None
    assert settings.rag_llm_external_authorized is False
    assert settings.rag_llm_openai_api_key is None


def test_rag_ollama_endpoint_rejects_embedded_credentials() -> None:
    with pytest.raises(ValidationError, match="embedded credentials"):
        Settings(rag_llm_ollama_url="http://user:password@ollama:11434", _env_file=None)


def test_rag_comparison_models_are_parsed_and_unique() -> None:
    settings = Settings(
        rag_llm_comparison_models="qwen2.5:7b, llama3.1:8b ",
        _env_file=None,
    )

    assert settings.rag_llm_comparison_models == ["qwen2.5:7b", "llama3.1:8b"]
    with pytest.raises(ValidationError, match="must be unique"):
        Settings(
            rag_llm_comparison_models=["qwen2.5:7b", "QWEN2.5:7B"],
            _env_file=None,
        )


def test_distributed_execution_requires_shared_s3_output_storage(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name in (
        "DATABASE_URL",
        "POSTGRES_DB",
        "RAW_STORAGE_BACKEND",
        "DAGSTER_S3_BUCKET",
        "DAGSTER_POSTGRES_DB",
    ):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(ValidationError, match="RAW_STORAGE_BACKEND=s3"):
        Settings(orchestration_execution_mode="distributed", _env_file=None)
    with pytest.raises(ValidationError, match="DAGSTER_S3_BUCKET"):
        Settings(
            orchestration_execution_mode="distributed",
            raw_storage_backend="s3",
            _env_file=None,
        )
    settings = Settings(
        orchestration_execution_mode="distributed",
        raw_storage_backend="s3",
        dagster_s3_bucket="private-step-outputs",
        _env_file=None,
    )
    assert settings.orchestration_execution_mode == "distributed"

    with pytest.raises(ValidationError, match="must differ"):
        Settings(
            orchestration_execution_mode="distributed",
            raw_storage_backend="s3",
            dagster_s3_bucket="private-step-outputs",
            dagster_postgres_db="data_platform",
            database_url=None,
            postgres_db="data_platform",
            _env_file=None,
        )


def test_comma_separated_cors_origins_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("API_CORS_ORIGINS", "https://app.example.com,https://admin.example.com")
    settings = Settings(_env_file=None)
    assert settings.api_cors_origins == ["https://app.example.com", "https://admin.example.com"]


def test_production_rejects_debug_mode() -> None:
    with pytest.raises(ValidationError):
        Settings(app_env="production", app_debug=True)


def test_production_rejects_insecure_passwords() -> None:
    with pytest.raises(ValidationError):
        Settings(app_env="production", postgres_password="development-only")


def test_production_rejects_insecure_database_url() -> None:
    with pytest.raises(ValidationError, match="POSTGRES_PASSWORD"):
        Settings(
            app_env="production",
            database_url="postgresql://user:development-only@db:5432/platform",
            postgres_password="strong-postgres-secret",
        )


def test_production_rejects_local_cors_origin() -> None:
    with pytest.raises(ValidationError, match="API_CORS_ORIGINS"):
        Settings(
            app_env="production",
            postgres_password="strong-postgres-secret",
            s3_access_key="storage-user",
            s3_secret_key="strong-storage-secret",
        )


def valid_production_settings(**overrides: str | int | bool) -> dict[str, str | int | bool]:
    return {
        "app_env": "production",
        "postgres_password": "strong-postgres-secret",
        "s3_access_key": "storage-user",
        "s3_secret_key": "strong-storage-secret",
        "api_cors_origins": "https://app.example.com",
        "api_base_url": "https://api.example.com",
        "dashboard_public_url": "https://app.example.com",
        "oidc_issuer": "https://identity.example.com/realms/platform",
        "s3_endpoint_url": "https://s3.example.com",
        "qdrant_url": "https://qdrant.example.com",
        "smtp_host": "smtp.example.com",
        "smtp_port": 587,
        "smtp_username": "mailer",
        "smtp_password": "strong-mail-secret",
        "smtp_from": "no-reply@example.com",
        "smtp_use_tls": True,
        "credential_encryption_provider": "aws_kms",
        "credential_kms_key_id": "arn:aws:kms:us-east-1:123456789012:key/example",
        "aws_region": "us-east-1",
        "api_key_digest_secret": "a" * 64,
        **overrides,
    }


def test_production_accepts_secure_endpoint_configuration() -> None:
    settings = Settings(**valid_production_settings(), _env_file=None)
    assert settings.credential_encryption_provider == "aws_kms"
    assert settings.smtp_use_tls is True


def test_distributed_production_requires_dagster_database_tls() -> None:
    values = valid_production_settings(
        orchestration_execution_mode="distributed",
        raw_storage_backend="s3",
        dagster_s3_bucket="private-step-outputs",
    )
    with pytest.raises(ValidationError, match="Dagster PostgreSQL TLS"):
        Settings(**values, _env_file=None)
    settings = Settings(
        **valid_production_settings(
            orchestration_execution_mode="distributed",
            raw_storage_backend="s3",
            dagster_s3_bucket="private-step-outputs",
            dagster_postgres_sslmode="verify-full",
        ),
        _env_file=None,
    )
    assert settings.dagster_postgres_sslmode == "verify-full"


def test_production_requires_https_for_all_service_endpoints() -> None:
    with pytest.raises(ValidationError, match="API_BASE_URL"):
        Settings(**valid_production_settings(api_base_url="http://api.example.com"), _env_file=None)


def test_production_requires_authenticated_smtp() -> None:
    with pytest.raises(ValidationError, match="authenticated STARTTLS"):
        Settings(**valid_production_settings(smtp_use_tls=False), _env_file=None)


def test_production_requires_kms_key_configuration() -> None:
    with pytest.raises(ValidationError, match="AWS KMS"):
        Settings(
            **valid_production_settings(credential_kms_key_id=""),
            _env_file=None,
        )


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"s3_access_key": "development-only"}, "S3_ACCESS_KEY"),
        ({"s3_secret_key": "development-only"}, "S3_SECRET_KEY"),
        ({"smtp_from": "no-reply@example.local"}, "SMTP_FROM"),
        ({"api_key_digest_secret": "short"}, "API_KEY_DIGEST_SECRET"),
    ],
)
def test_production_rejects_weak_storage_and_sender_configuration(
    overrides: dict[str, str], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        Settings(**valid_production_settings(**overrides), _env_file=None)


def valid_staging_settings(**overrides: str | int | bool) -> dict[str, str | int | bool]:
    return {
        "app_env": "staging",
        "app_debug": False,
        "postgres_password": "strong-postgres-secret",
        "s3_access_key": "storage-user",
        "s3_secret_key": "strong-storage-secret",
        "api_cors_origins": "https://app.staging.example.com",
        "api_base_url": "https://api.staging.example.com",
        "dashboard_public_url": "https://app.staging.example.com",
        "oidc_issuer": "https://identity.staging.example.com/realms/platform",
        "credential_encryption_key": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "api_key_digest_secret": "a" * 64,
        **overrides,
    }


def test_staging_accepts_explicit_secure_configuration() -> None:
    settings = Settings(**valid_staging_settings(), _env_file=None)

    assert settings.app_env == "staging"
    assert settings.api_base_url == "https://api.staging.example.com"


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"app_debug": True}, "APP_DEBUG"),
        ({"s3_secret_key": "development-only"}, "S3_SECRET_KEY"),
        ({"api_cors_origins": "http://app.staging.example.com"}, "API_CORS_ORIGINS"),
        ({"dashboard_public_url": "http://app.staging.example.com"}, "DASHBOARD_PUBLIC_URL"),
        ({"api_key_digest_secret": "short"}, "API_KEY_DIGEST_SECRET"),
        ({"credential_encryption_key": ""}, "CREDENTIAL_ENCRYPTION_KEY"),
    ],
)
def test_staging_rejects_unsafe_configuration(
    overrides: dict[str, str | bool], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        Settings(**valid_staging_settings(**overrides), _env_file=None)


def test_endpoint_and_host_configuration_normalizes_safe_values() -> None:
    settings = Settings(
        connector_allowed_hosts=" Example.COM, api.example.com ",
        notification_webhook_allowed_hosts=" Hooks.EXAMPLE.com ",
        platform_admin_subjects=" admin-one, admin-two ",
        prometheus_url="https://metrics.example.com/",
        _env_file=None,
    )
    assert settings.connector_allowed_hosts == ["example.com", "api.example.com"]
    assert settings.notification_webhook_allowed_hosts == ["hooks.example.com"]
    assert settings.platform_admin_subjects == ["admin-one", "admin-two"]
    assert settings.prometheus_url == "https://metrics.example.com"


@pytest.mark.parametrize(
    "endpoint", ["metrics.example.com", "https://user:pass@metrics.example.com"]
)
def test_monitoring_endpoint_rejects_relative_or_embedded_credentials(endpoint: str) -> None:
    with pytest.raises(ValidationError, match="Monitoring endpoints"):
        Settings(prometheus_url=endpoint, _env_file=None)
