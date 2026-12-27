"""Short-lived subject cutoff for locally validated Keycloak access tokens."""

import hashlib
from collections.abc import Awaitable
from datetime import UTC, datetime
from typing import cast

from platform_shared import get_settings
from redis.exceptions import RedisError

from ..cache.redis import get_redis


class TokenRevocationUnavailable(Exception):
    pass


def _key(issuer: str, subject: str) -> str:
    identity = f"{issuer}\x00{subject}".encode()
    return f"auth:revoked-before:{hashlib.sha256(identity).hexdigest()}"


async def reject_revoked_token(issuer: str, subject: str, issued_at: int) -> None:
    client = get_redis()
    try:
        cutoff = await client.get(_key(issuer, subject))
    except (RedisError, OSError) as error:
        raise TokenRevocationUnavailable from error
    finally:
        await client.aclose()
    if cutoff is not None and issued_at <= int(cutoff):
        raise TokenRevoked


async def revoke_subject_tokens(issuer: str, subject: str) -> None:
    client = get_redis()
    cutoff = int(datetime.now(UTC).timestamp())
    settings = get_settings()
    ttl = settings.oidc_access_token_max_lifetime_seconds + settings.oidc_clock_skew_seconds + 60
    try:
        # Preserve the newest cutoff when logout requests race.
        await cast(
            Awaitable[int],  # redis-py's async eval overload is typed as a direct result.
            client.eval(
                "local old=redis.call('GET',KEYS[1]); "
                "if not old or tonumber(old)<tonumber(ARGV[1]) then "
                "redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2]) end; return 1",
                1,
                _key(issuer, subject),
                cutoff,
                ttl,
            ),
        )
    except (RedisError, OSError) as error:
        raise TokenRevocationUnavailable from error
    finally:
        await client.aclose()


class TokenRevoked(Exception):
    pass
