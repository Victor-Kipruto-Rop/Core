import pytest
from platform_shared import Settings
from pydantic import ValidationError


def test_development_defaults_are_safe(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_HOST", raising=False)
    settings = Settings(app_env="development", _env_file=None)
    assert settings.app_env == "development"
    assert settings.app_name == "Core API"
    assert settings.app_description == "API for Core — The Unified Data Platform."
    assert settings.api_port == 8000
    assert settings.dashboard_public_url == "http://localhost:3001"
    assert settings.smtp_host == "mailpit"
    assert settings.smtp_port == 1025
    assert "localhost" in settings.resolved_database_url


def test_database_pool_size_can_disable_pooling_for_async_worker_threads() -> None:
    settings = Settings(database_pool_size=0, _env_file=None)

    assert settings.database_pool_size == 0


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
