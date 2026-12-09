import pytest
from httpx import ASGITransport, AsyncClient
from platform_api.main import create_app


@pytest.mark.asyncio
async def test_health_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    from platform_api.routes import health

    async def unhealthy_postgres() -> object:
        from platform_shared import HealthCheckResult

        return HealthCheckResult("postgresql", "unhealthy", "offline")

    async def healthy(name: str) -> object:
        from platform_shared import HealthCheckResult

        return HealthCheckResult(name, "healthy")

    async def redis_check() -> object:
        return await healthy("redis")

    async def minio_check() -> object:
        return await healthy("minio")

    async def qdrant_check() -> object:
        return await healthy("qdrant")

    monkeypatch.setattr(health, "check_postgres", unhealthy_postgres)
    monkeypatch.setattr(health, "check_redis", redis_check)
    monkeypatch.setattr(health, "check_minio", minio_check)
    monkeypatch.setattr(health, "check_qdrant", qdrant_check)

    async with AsyncClient(
        transport=ASGITransport(app=create_app()), base_url="http://testserver"
    ) as client:
        response = await client.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["status"] == "degraded"
    assert any(item["name"] == "postgresql" for item in response.json()["dependencies"])


@pytest.mark.asyncio
async def test_ready_when_all_dependencies_are_healthy(monkeypatch: pytest.MonkeyPatch) -> None:
    from platform_api.routes import health
    from platform_shared import HealthCheckResult

    for name in ("postgres", "redis", "minio", "qdrant"):

        async def healthy(service_name: str = name) -> HealthCheckResult:
            return HealthCheckResult(service_name, "healthy")

        monkeypatch.setattr(health, f"check_{name}", healthy)

    async with AsyncClient(
        transport=ASGITransport(app=create_app()), base_url="http://testserver"
    ) as client:
        response = await client.get("/health/ready")
    assert response.status_code == 200
    assert response.json()["status"] == "ready"
