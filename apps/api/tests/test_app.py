from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from platform_api.main import create_app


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
