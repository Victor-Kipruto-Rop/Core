"""Live Redis acceptance for embedding cache writes and cache hits."""

import json
import os
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
import pytest
from platform_api.vector import engine as vector_engine
from platform_shared import get_settings
from pydantic import SecretStr
from redis.asyncio import Redis

_REDIS_URL = os.getenv("PHASE12_REDIS_URL")
_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1" and _REDIS_URL is not None


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 and PHASE12_REDIS_URL to run against Redis.",
)
async def test_live_redis_stores_embedding_and_serves_a_cache_hit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert _REDIS_URL is not None
    settings = get_settings().model_copy(
        update={
            "redis_url": _REDIS_URL,
            "embedding_openai_api_key": SecretStr("synthetic-cache-test-key"),
        }
    )
    monkeypatch.setattr(vector_engine, "get_settings", lambda: settings)
    original_client = httpx.AsyncClient
    provider_calls = 0

    async def provider_response(request: httpx.Request) -> httpx.Response:
        nonlocal provider_calls
        provider_calls += 1
        payload = json.loads(request.content)
        input_count = len(payload["input"])
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": index, "embedding": [0.1, 0.2, 0.3]} for index in range(input_count)
                ]
            },
        )

    def mock_provider_client(*, timeout: float) -> httpx.AsyncClient:
        return original_client(
            timeout=timeout,
            transport=httpx.MockTransport(provider_response),
        )

    monkeypatch.setattr(vector_engine.httpx, "AsyncClient", mock_provider_client)
    text = f"synthetic redis cache acceptance {uuid4()}"
    cache_key = (
        f"phase12:embedding:"
        f"{vector_engine.embedding_cache_key('openai', 'text-embedding-3-small', 3, text)}"
    )
    redis_url = urlsplit(_REDIS_URL)
    redis_host = redis_url.hostname
    assert redis_host is not None
    redis_client = Redis(
        host=redis_host,
        port=redis_url.port or 6379,
        db=int(redis_url.path.strip("/") or "0"),
        decode_responses=True,
    )
    try:
        first = await vector_engine.embed(
            [text],
            "openai",
            "text-embedding-3-small",
            3,
        )
        cached_value = await redis_client.get(cache_key)
        ttl_seconds = await redis_client.ttl(cache_key)
        second = await vector_engine.embed(
            [text],
            "openai",
            "text-embedding-3-small",
            3,
        )
        assert first == [[0.1, 0.2, 0.3]]
        assert cached_value == json.dumps(first[0])
        assert 0 < ttl_seconds <= 7 * 24 * 60 * 60
        assert second == first
        assert provider_calls == 1
    finally:
        await redis_client.delete(cache_key)
        await redis_client.aclose()
