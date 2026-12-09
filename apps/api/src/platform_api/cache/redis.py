from collections.abc import Callable
from typing import cast

from platform_shared import get_settings
from redis.asyncio import Redis


def get_redis() -> Redis:
    from_url = cast(Callable[..., Redis], Redis.from_url)  # pyright: ignore[reportUnknownMemberType]
    return from_url(
        get_settings().resolved_redis_url,
        socket_timeout=3,
        socket_connect_timeout=3,
        decode_responses=True,
    )
