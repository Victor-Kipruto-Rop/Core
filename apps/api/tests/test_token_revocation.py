from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints import auth as auth_endpoint
from platform_api.core import token_revocation
from redis.exceptions import ConnectionError as RedisConnectionError


class FakeRedis:
    def __init__(self) -> None:
        self.values: dict[str, str] = {}
        self.closed = False
        self.fail = False

    async def get(self, key: str) -> str | None:
        if self.fail:
            raise RedisConnectionError("unavailable")
        return self.values.get(key)

    async def eval(self, _script: str, _keys: int, key: str, cutoff: int, _ttl: int) -> int:
        if self.fail:
            raise RedisConnectionError("unavailable")
        self.values[key] = str(max(int(self.values.get(key, "0")), cutoff))
        return 1

    async def aclose(self) -> None:
        self.closed = True


async def test_subject_logout_rejects_prior_token_immediately(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    redis = FakeRedis()
    monkeypatch.setattr(token_revocation, "get_redis", lambda: redis)
    await token_revocation.revoke_subject_tokens("issuer", "user")
    key = token_revocation._key("issuer", "user")
    cutoff = int(redis.values[key])

    with pytest.raises(token_revocation.TokenRevoked):
        await token_revocation.reject_revoked_token("issuer", "user", cutoff)
    await token_revocation.reject_revoked_token("issuer", "other", cutoff)
    await token_revocation.reject_revoked_token("issuer", "user", cutoff + 1)


async def test_revocation_store_failure_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    redis = FakeRedis()
    redis.fail = True
    monkeypatch.setattr(token_revocation, "get_redis", lambda: redis)
    with pytest.raises(token_revocation.TokenRevocationUnavailable):
        await token_revocation.reject_revoked_token("issuer", "user", 1)
    with pytest.raises(token_revocation.TokenRevocationUnavailable):
        await token_revocation.revoke_subject_tokens("issuer", "user")


async def test_logout_records_cutoff_before_upstream_revocation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    async def record(_issuer: str, _subject: str) -> None:
        calls.append("cutoff")

    async def revoke(_subject: str, _issuer: str) -> None:
        calls.append("provider")

    monkeypatch.setattr(auth_endpoint, "revoke_subject_tokens", record)
    monkeypatch.setattr(auth_endpoint, "revoke_upstream_sessions", revoke)
    principal = SimpleNamespace(principal_type="user", issuer="issuer", subject="user")
    result = await auth_endpoint.auth_logout(principal)
    assert calls == ["cutoff", "provider"]
    assert result["data"]["logged_out"] is True


async def test_logout_reports_store_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        auth_endpoint,
        "revoke_subject_tokens",
        AsyncMock(side_effect=token_revocation.TokenRevocationUnavailable()),
    )
    upstream = AsyncMock()
    monkeypatch.setattr(auth_endpoint, "revoke_upstream_sessions", upstream)
    with pytest.raises(HTTPException) as error:
        await auth_endpoint.auth_logout(
            SimpleNamespace(principal_type="user", issuer="issuer", subject="user")
        )
    assert error.value.status_code == 503
    upstream.assert_not_awaited()
