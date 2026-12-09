from collections.abc import Awaitable, Callable
from typing import cast

import asyncpg
import httpx
from platform_shared import HealthCheckResult, get_settings
from redis.asyncio import Redis
from redis.exceptions import RedisError


async def check_postgres() -> HealthCheckResult:
    settings = get_settings()
    try:
        # asyncpg's published connect annotation leaves its return type unknown to Pyright.
        connect = cast(Callable[..., Awaitable[asyncpg.Connection]], getattr(asyncpg, "connect"))  # noqa: B009
        if settings.database_url:
            dsn = settings.database_url.replace("postgresql+asyncpg://", "postgresql://", 1)
            connection = await connect(dsn=dsn, timeout=2)
        else:
            connection = await connect(
                host=settings.postgres_host,
                port=settings.postgres_port,
                database=settings.postgres_db,
                user=settings.postgres_user,
                password=settings.postgres_password.get_secret_value(),
                timeout=2,
            )
        try:
            fetchval = cast(Callable[[str], Awaitable[object]], getattr(connection, "fetchval"))  # noqa: B009
            if await fetchval("SELECT 1") != 1:
                return HealthCheckResult("postgresql", "unhealthy", "Unexpected query result")
        finally:
            close = cast(Callable[[], Awaitable[None]], getattr(connection, "close"))  # noqa: B009
            await close()
        return HealthCheckResult("postgresql", "healthy")
    except (asyncpg.PostgresError, OSError, TimeoutError) as exc:
        return HealthCheckResult("postgresql", "unhealthy", type(exc).__name__)


async def check_redis() -> HealthCheckResult:
    settings = get_settings()
    try:
        # Redis's published return types include synchronous variants for async methods.
        from_url = cast(Callable[..., Redis], getattr(Redis, "from_url"))  # noqa: B009
        async with from_url(
            settings.resolved_redis_url,
            socket_connect_timeout=2,
            socket_timeout=2,
        ) as client:
            ping = cast(Callable[[], Awaitable[bool]], getattr(client, "ping"))  # noqa: B009
            if await ping():
                return HealthCheckResult("redis", "healthy")
            return HealthCheckResult("redis", "unhealthy", "PING returned false")
    except (RedisError, OSError, TimeoutError) as exc:
        return HealthCheckResult("redis", "unhealthy", type(exc).__name__)


async def check_minio() -> HealthCheckResult:
    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            response = await client.get(
                f"{settings.s3_endpoint_url.rstrip('/')}/minio/health/ready"
            )
        if response.status_code == 200:
            return HealthCheckResult("minio", "healthy")
        return HealthCheckResult("minio", "unhealthy", f"HTTP {response.status_code}")
    except httpx.RequestError as exc:
        return HealthCheckResult("minio", "unhealthy", type(exc).__name__)


async def check_qdrant() -> HealthCheckResult:
    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            response = await client.get(f"{settings.qdrant_url.rstrip('/')}/healthz")
        if response.status_code == 200:
            return HealthCheckResult("qdrant", "healthy")
        return HealthCheckResult("qdrant", "unhealthy", f"HTTP {response.status_code}")
    except httpx.RequestError as exc:
        return HealthCheckResult("qdrant", "unhealthy", type(exc).__name__)
