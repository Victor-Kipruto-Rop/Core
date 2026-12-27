from functools import lru_cache
from typing import Annotated, Literal, cast
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from .branding import BRAND


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = f"{BRAND.name} API"
    app_description: str = f"API for {BRAND.name}: {BRAND.descriptor}."
    app_version: str = "0.1.0"
    app_env: str = Field(
        default="development",
        pattern="^(development|testing|staging|production)$",
    )
    app_debug: bool = False
    log_level: str = Field(default="INFO", pattern="^(DEBUG|INFO|WARNING|ERROR|CRITICAL)$")

    api_host: str = "0.0.0.0"
    api_port: int = Field(default=8000, ge=1, le=65535)
    api_base_url: str = "http://localhost:8000"
    api_cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:3000"]

    postgres_host: str = "localhost"
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "data_platform"
    postgres_user: str = "data_platform"
    postgres_password: SecretStr = SecretStr("development-only")
    database_url: str | None = None
    database_pool_size: int = Field(default=10, ge=0, le=100)
    database_max_overflow: int = Field(default=20, ge=0, le=100)
    database_pool_timeout: int = Field(default=30, ge=1, le=300)

    redis_host: str = "localhost"
    redis_port: int = Field(default=6379, ge=1, le=65535)
    redis_url: str | None = None

    s3_endpoint_url: str = "http://localhost:9000"
    s3_access_key: SecretStr = SecretStr("data-platform")
    s3_secret_key: SecretStr = SecretStr("development-only")
    s3_region: str = "us-east-1"
    s3_bucket: str = "data-platform"
    raw_storage_path: str = "data/raw"
    raw_storage_backend: Literal["local", "s3"] = "local"
    storage_max_workspace_bytes: int = Field(default=1099511627776, ge=1)
    storage_max_upload_bytes: int = Field(default=1073741824, ge=1)
    storage_multipart_threshold_bytes: int = Field(default=67108864, ge=1)
    storage_download_url_ttl_seconds: int = Field(default=300, ge=1, le=3600)
    connector_file_root: str = "data/connectors"
    connector_allowed_hosts: Annotated[list[str], NoDecode] = []
    qdrant_url: str = "http://localhost:6333"
    qdrant_api_key: SecretStr | None = None
    embedding_openai_api_key: SecretStr | None = None
    embedding_ollama_url: str = "http://localhost:11434"
    rag_llm_provider: Literal["openai", "ollama"] | None = None
    rag_llm_model: str | None = Field(default=None, min_length=1, max_length=255)
    rag_llm_comparison_models: Annotated[list[str], NoDecode] = Field(default_factory=list)
    rag_llm_openai_api_key: SecretStr | None = None
    rag_llm_ollama_url: str = "http://localhost:11434"
    rag_llm_external_authorized: bool = False
    rag_llm_timeout_seconds: int = Field(default=30, ge=1, le=300)
    rag_llm_max_retries: int = Field(default=2, ge=0, le=5)
    rag_llm_max_output_tokens: int = Field(default=2048, ge=1, le=32768)

    otel_enabled: bool = False
    otel_service_name: str = "data-platform-api"
    otel_exporter_otlp_endpoint: str | None = None
    otel_exporter_otlp_logs_endpoint: str | None = None
    otel_trace_sample_ratio: float = Field(default=0.1, ge=0, le=1)
    metrics_enabled: bool = False
    metrics_host: str = "127.0.0.1"
    metrics_port: int = Field(default=9100, ge=1, le=65535)
    worker_metrics_port: int = Field(default=9101, ge=1, le=65535)
    scheduler_metrics_port: int = Field(default=9102, ge=1, le=65535)
    prometheus_url: str | None = None
    loki_url: str | None = None
    tempo_url: str | None = None
    alertmanager_url: str | None = None
    platform_admin_subjects: Annotated[list[str], NoDecode] = []
    admin_api_enabled: bool = False
    oidc_issuer: str | None = None
    oidc_server_issuer: str | None = None
    oidc_audience: str = "platform-api"
    oidc_jwks_cache_ttl: int = Field(default=300, ge=30, le=86400)
    oidc_clock_skew_seconds: int = Field(default=30, ge=0, le=300)
    oidc_access_token_max_lifetime_seconds: int = Field(default=300, ge=60, le=3600)
    keycloak_admin_username: str | None = None
    keycloak_admin_password: SecretStr | None = None
    identity_deletion_enabled: bool = False
    keycloak_deletion_client_id: str | None = None
    keycloak_deletion_client_secret: SecretStr | None = None
    dashboard_public_url: str = "http://localhost:3001"
    smtp_host: str = "mailpit"
    smtp_port: int = Field(default=1025, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from: str = "no-reply@data-platform.local"
    smtp_use_tls: bool = False
    contact_support_email: str | None = None
    notification_webhook_allowed_hosts: Annotated[list[str], NoDecode] = []
    notification_delivery_max_attempts: int = Field(default=5, ge=1, le=20)
    notification_delivery_lock_seconds: int = Field(default=120, ge=30, le=900)
    credential_encryption_key: SecretStr | None = None
    credential_encryption_provider: str = Field(
        default="fernet",
        pattern="^(fernet|aws_kms)$",
    )
    credential_kms_key_id: str | None = None
    aws_region: str = Field(default="us-east-1", min_length=1)
    api_key_digest_secret: SecretStr | None = None
    orchestration_max_parallel_tasks: int = Field(default=8, ge=1, le=256)
    orchestration_max_parallel_runs: int = Field(default=16, ge=1, le=256)
    orchestration_task_timeout_seconds: int = Field(default=300, ge=1, le=86400)
    orchestration_max_attempts: int = Field(default=3, ge=1, le=10)
    orchestration_retry_backoff_seconds: int = Field(default=5, ge=0, le=3600)
    orchestration_execution_mode: Literal["single_host", "distributed"] = "single_host"
    dagster_s3_bucket: str | None = None
    dagster_postgres_db: str = Field(
        default="data_platform_dagster", pattern=r"^[A-Za-z_][A-Za-z0-9_]{0,62}$"
    )
    dagster_postgres_sslmode: Literal[
        "disable", "prefer", "require", "verify-ca", "verify-full"
    ] = "prefer"

    @field_validator("api_cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("connector_allowed_hosts", mode="before")
    @classmethod
    def parse_connector_allowed_hosts(cls, value: object) -> object:
        if isinstance(value, str):
            return [host.strip().lower() for host in value.split(",") if host.strip()]
        return value

    @field_validator("platform_admin_subjects", mode="before")
    @classmethod
    def parse_platform_admin_subjects(cls, value: object) -> object:
        if isinstance(value, str):
            return [subject.strip() for subject in value.split(",") if subject.strip()]
        return value

    @field_validator("rag_llm_provider", "rag_llm_model", mode="before")
    @classmethod
    def parse_optional_rag_value(cls, value: object) -> object:
        return None if value == "" else value

    @field_validator("rag_llm_comparison_models", mode="before")
    @classmethod
    def parse_rag_llm_comparison_models(cls, value: object) -> object:
        if isinstance(value, str):
            return [model.strip() for model in value.split(",") if model.strip()]
        if isinstance(value, list):
            models: list[str] = []
            for model in cast(list[object], value):
                if not isinstance(model, str):
                    raise ValueError("RAG LLM comparison model names must be strings")
                if model.strip():
                    models.append(model.strip())
            return models
        return value

    @field_validator("rag_llm_comparison_models")
    @classmethod
    def require_unique_rag_llm_comparison_models(cls, value: list[str]) -> list[str]:
        if len({model.casefold() for model in value}) != len(value):
            raise ValueError("RAG LLM comparison models must be unique")
        if any(
            len(model) > 255 or model.startswith(("openai/", "ollama_chat/")) for model in value
        ):
            raise ValueError(
                "RAG LLM comparison model names must be bare and at most 255 characters"
            )
        return value

    @field_validator("rag_llm_ollama_url")
    @classmethod
    def validate_rag_ollama_url(cls, value: str) -> str:
        parsed = urlsplit(value)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError(
                "RAG_LLM_OLLAMA_URL must be absolute HTTP(S) without embedded credentials"
            )
        return value.rstrip("/")

    @field_validator("notification_webhook_allowed_hosts", mode="before")
    @classmethod
    def parse_notification_webhook_allowed_hosts(cls, value: object) -> object:
        if isinstance(value, str):
            return [host.strip().lower() for host in value.split(",") if host.strip()]
        return value

    @field_validator(
        "otel_exporter_otlp_endpoint",
        "otel_exporter_otlp_logs_endpoint",
        "prometheus_url",
        "loki_url",
        "tempo_url",
        "alertmanager_url",
    )
    @classmethod
    def validate_monitoring_endpoint(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        parsed = urlsplit(value)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Monitoring endpoints must be absolute HTTP(S) URLs")
        if parsed.username or parsed.password:
            raise ValueError("Monitoring endpoints must not embed credentials in URLs")
        return value.rstrip("/")

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        if self.identity_deletion_enabled and (
            not self.oidc_issuer
            or not self.oidc_server_issuer
            or not self.keycloak_deletion_client_id
            or not self.keycloak_deletion_client_secret
            or not self.keycloak_deletion_client_secret.get_secret_value()
        ):
            raise ValueError("Identity deletion requires an explicitly configured identity client")
        if self.orchestration_execution_mode == "distributed":
            core_database_name = (
                urlsplit(self.database_url).path.lstrip("/")
                if self.database_url
                else self.postgres_db
            )
            if self.dagster_postgres_db == core_database_name:
                raise ValueError("DAGSTER_POSTGRES_DB must differ from the Core database")
            if self.app_env == "production" and self.dagster_postgres_sslmode not in {
                "require",
                "verify-ca",
                "verify-full",
            }:
                raise ValueError("Distributed production requires Dagster PostgreSQL TLS")
            if self.raw_storage_backend != "s3":
                raise ValueError("Distributed orchestration requires RAW_STORAGE_BACKEND=s3")
            if not self.dagster_s3_bucket or "/" in self.dagster_s3_bucket:
                raise ValueError("Distributed orchestration requires DAGSTER_S3_BUCKET")
        if self.app_env in {"staging", "production"}:
            if self.app_debug:
                raise ValueError("APP_DEBUG must be false in staging and production")
            insecure = {"", "development-only", "data-platform", "changeme"}
            database_password = (
                urlsplit(self.database_url).password
                if self.database_url
                else self.postgres_password.get_secret_value()
            )
            if database_password in insecure or database_password is None:
                raise ValueError("POSTGRES_PASSWORD must be a secure secret outside development")
            if self.s3_access_key.get_secret_value() in insecure:
                raise ValueError("S3_ACCESS_KEY must be configured outside development")
            if self.s3_secret_key.get_secret_value() in insecure:
                raise ValueError("S3_SECRET_KEY must be a secure secret outside development")
            if not self.api_cors_origins or any(
                "*" in origin or "localhost" in origin or "127.0.0.1" in origin
                for origin in self.api_cors_origins
            ):
                raise ValueError("API_CORS_ORIGINS must list explicit non-local origins")
        if self.app_env == "staging":
            if any(urlsplit(origin).scheme != "https" for origin in self.api_cors_origins):
                raise ValueError("Staging API_CORS_ORIGINS must use HTTPS")
            for name, endpoint in (
                ("API_BASE_URL", self.api_base_url),
                ("DASHBOARD_PUBLIC_URL", self.dashboard_public_url),
                ("OIDC_ISSUER", self.oidc_issuer or ""),
            ):
                parsed = urlsplit(endpoint)
                if parsed.scheme != "https" or not parsed.netloc:
                    raise ValueError(f"{name} must be an HTTPS URL in staging")
            if (
                not self.api_key_digest_secret
                or len(self.api_key_digest_secret.get_secret_value()) < 32
            ):
                raise ValueError("API_KEY_DIGEST_SECRET must contain at least 32 characters")
            if self.credential_encryption_provider == "fernet":
                if (
                    not self.credential_encryption_key
                    or not self.credential_encryption_key.get_secret_value()
                ):
                    raise ValueError("Staging credentials require CREDENTIAL_ENCRYPTION_KEY")
            elif not self.credential_kms_key_id:
                raise ValueError("Staging AWS KMS credentials require CREDENTIAL_KMS_KEY_ID")
        if self.app_env == "production":
            for name, endpoint in (
                ("API_BASE_URL", self.api_base_url),
                ("DASHBOARD_PUBLIC_URL", self.dashboard_public_url),
                ("OIDC_ISSUER", self.oidc_issuer or ""),
                ("S3_ENDPOINT_URL", self.s3_endpoint_url),
                ("QDRANT_URL", self.qdrant_url),
            ):
                parsed = urlsplit(endpoint)
                if parsed.scheme != "https" or not parsed.netloc:
                    raise ValueError(f"{name} must be an HTTPS URL in production")
            if (
                not self.smtp_host
                or self.smtp_host.lower() in {"localhost", "mailpit"}
                or not self.smtp_use_tls
                or not self.smtp_username
                or self.smtp_password is None
                or not self.smtp_password.get_secret_value()
            ):
                raise ValueError("Production SMTP must use authenticated STARTTLS")
            sender_domain = self.smtp_from.rsplit("@", 1)[-1].lower()
            if "@" not in self.smtp_from or sender_domain.endswith(
                (".local", ".localhost", ".internal")
            ):
                raise ValueError("SMTP_FROM must use a production sender domain")
            if (
                not self.api_key_digest_secret
                or len(self.api_key_digest_secret.get_secret_value()) < 32
            ):
                raise ValueError("API_KEY_DIGEST_SECRET must contain at least 32 characters")
            if self.credential_encryption_provider != "aws_kms" or not self.credential_kms_key_id:
                raise ValueError("Production credentials require AWS KMS and CREDENTIAL_KMS_KEY_ID")
        return self

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        password = self.postgres_password.get_secret_value()
        return (
            f"postgresql://{self.postgres_user}:{password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def resolved_redis_url(self) -> str:
        return self.redis_url or f"redis://{self.redis_host}:{self.redis_port}/0"


@lru_cache
def get_settings() -> Settings:
    return Settings()
