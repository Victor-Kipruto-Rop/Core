import asyncpg
import httpx
import pytest
from platform_api import health
from platform_shared import Settings
from redis.asyncio import Redis


@pytest.mark.asyncio
async def test_postgres_readiness_executes_query_and_closes_connection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    closed = False

    class Connection:
        async def fetchval(self, query: str) -> int:
            assert query == "SELECT 1"
            return 1

        async def close(self) -> None:
            nonlocal closed
            closed = True

    async def connect(**kwargs: object) -> Connection:
        assert kwargs["database"] == "data_platform"
        return Connection()

    monkeypatch.setattr(
        health,
        "get_settings",
        lambda: Settings(database_url=None, postgres_db="data_platform", _env_file=None),
    )
    monkeypatch.setattr(asyncpg, "connect", connect)
    result = await health.check_postgres()
    assert result.healthy
    assert closed


@pytest.mark.asyncio
async def test_postgres_readiness_redacts_connection_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def connect(**kwargs: object) -> None:
        del kwargs
        raise OSError("private-password")

    monkeypatch.setattr(asyncpg, "connect", connect)
    result = await health.check_postgres()
    assert not result.healthy
    assert result.detail == "OSError"


@pytest.mark.asyncio
async def test_postgres_readiness_accepts_sqlalchemy_async_dsn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Connection:
        async def fetchval(self, query: str) -> int:
            assert query == "SELECT 1"
            return 1

        async def close(self) -> None:
            return None

    async def connect(**kwargs: object) -> Connection:
        assert kwargs["dsn"] == "postgresql://user:password@localhost/platform"
        return Connection()

    monkeypatch.setattr(
        health,
        "get_settings",
        lambda: Settings(database_url="postgresql+asyncpg://user:password@localhost/platform"),
    )
    monkeypatch.setattr(asyncpg, "connect", connect)
    assert (await health.check_postgres()).healthy


@pytest.mark.asyncio
async def test_redis_readiness_sends_ping(monkeypatch: pytest.MonkeyPatch) -> None:
    pinged = False

    class Client:
        async def __aenter__(self) -> "Client":
            return self

        async def __aexit__(self, *_args: object) -> None:
            return None

        async def ping(self) -> bool:
            nonlocal pinged
            pinged = True
            return True

    def from_url(url: str, **kwargs: object) -> Client:
        assert url.startswith("redis://")
        assert kwargs["socket_timeout"] == 2
        return Client()

    monkeypatch.setattr(Redis, "from_url", from_url)
    result = await health.check_redis()
    assert result.healthy
    assert pinged


@pytest.mark.asyncio
async def test_minio_readiness_uses_readiness_probe(monkeypatch: pytest.MonkeyPatch) -> None:
    original_client = httpx.AsyncClient

    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/minio/health/ready"
        return httpx.Response(503)

    monkeypatch.setattr(
        health.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(transport=httpx.MockTransport(respond), **kwargs),
    )
    result = await health.check_minio()
    assert not result.healthy
    assert result.detail == "HTTP 503"
