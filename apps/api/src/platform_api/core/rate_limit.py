from fastapi import HTTPException, Request
from redis.exceptions import RedisError

from ..cache.redis import get_redis


async def enforce_rate_limit(
    request: Request,
    namespace: str,
    limit: int,
    window_seconds: int,
) -> None:
    principal = getattr(request.state, "correlation_id", "anonymous")
    client = get_redis()
    key = f"ratelimit:{namespace}:{principal}"
    try:
        count = await client.incr(key)
        if count == 1:
            await client.expire(key, window_seconds)
        if count > limit:
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded",
                headers={"Retry-After": str(window_seconds)},
            )
    except HTTPException:
        raise
    except RedisError as exc:
        raise HTTPException(status_code=503, detail="Rate limiting unavailable") from exc
    finally:
        await client.aclose()
