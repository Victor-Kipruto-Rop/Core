from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from platform_api import main
from platform_api.api.v1.endpoints import status
from platform_api.main import create_app
from platform_api.monitoring.backends import MonitoringBackendUnavailable
from platform_shared import Settings


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=create_app()), base_url="http://testserver"
    ) as api_client:
        yield api_client


async def test_startup_lifespan() -> None:
    app = create_app()
    async with app.router.lifespan_context(app):
        assert app.title


async def test_root(client: AsyncClient) -> None:
    response = await client.get("/")
    assert response.status_code == 200
    assert response.json()["status"] == "running"


async def test_liveness_is_independent_of_dependencies(client: AsyncClient) -> None:
    response = await client.get("/health/live")
    assert response.status_code == 200
    assert response.json()["status"] == "alive"


async def test_version_endpoint(client: AsyncClient) -> None:
    response = await client.get("/api/v1/version")
    assert response.status_code == 200
    assert response.json()["version"] == "0.1.0"


async def test_public_status_reads_bypass_production_auth_without_opening_other_routes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        app_env="production",
        api_cors_origins=["https://status.example.test"],
        api_base_url="https://api.example.test",
        dashboard_public_url="https://dashboard.example.test",
        oidc_issuer="https://identity.example.test",
        s3_endpoint_url="https://storage.example.test",
        qdrant_url="https://vector.example.test",
        postgres_password="secure-test-password",
        s3_access_key="test-access-key",
        s3_secret_key="secure-test-secret",
        smtp_host="smtp.example.test",
        smtp_use_tls=True,
        smtp_username="test-user",
        smtp_password="test-password",
        smtp_from="no-reply@example.test",
        api_key_digest_secret="d" * 32,
        credential_encryption_provider="aws_kms",
        credential_kms_key_id="test-key",
    )

    class UnavailableBackend:
        async def prometheus_query(self, _query: str) -> list[dict[str, object]]:
            raise MonitoringBackendUnavailable("prometheus")

        async def prometheus_query_range(
            self,
            _query: str,
            _start: int,
            _end: int,
            _step: int,
        ) -> list[dict[str, object]]:
            raise MonitoringBackendUnavailable("prometheus")

    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(status, "get_settings", lambda: settings)
    monkeypatch.setattr(status, "MonitoringBackends", lambda _settings: UnavailableBackend())

    async with AsyncClient(
        transport=ASGITransport(app=create_app()),
        base_url="http://testserver",
    ) as api_client:
        public_responses = [
            await api_client.get("/api/v1/status"),
            await api_client.get("/api/v1/status/summary"),
            await api_client.get("/api/v1/status/services/core-api/uptime"),
        ]
        protected_response = await api_client.get("/api/v1/version")
        status_like_response = await api_client.get("/api/v1/status-private")

    assert [response.status_code for response in public_responses] == [503, 503, 503]
    assert protected_response.status_code == 401
    assert status_like_response.status_code == 401


async def test_openapi_and_documentation_routes(client: AsyncClient) -> None:
    docs = await client.get("/docs")
    openapi = await client.get("/openapi.json")
    assert docs.status_code == 200
    assert openapi.status_code == 200
    assert "/health/ready" in openapi.json()["paths"]


async def test_correlation_id_is_returned(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"X-Correlation-ID": "test-correlation"})
    assert response.status_code == 200
    assert response.headers["x-correlation-id"] == "test-correlation"


async def test_invalid_correlation_id_is_replaced(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"X-Correlation-ID": "bad id"})
    assert response.status_code == 200
    assert response.headers["x-correlation-id"] != "bad id"


async def test_security_headers_are_present(client: AsyncClient) -> None:
    response = await client.get("/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"


async def test_standard_error_includes_correlation_id(client: AsyncClient) -> None:
    response = await client.get("/missing", headers={"X-Correlation-ID": "missing-route"})
    assert response.status_code == 404
    assert response.json() == {
        "error": {
            "code": "RESOURCE_NOT_FOUND",
            "message": "The requested resource is unavailable.",
            "details": [],
        },
        "meta": {"request_id": "missing-route"},
    }
