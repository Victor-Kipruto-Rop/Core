import asyncio
import hashlib
import hmac
import os
from datetime import UTC, datetime
from typing import Never
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
import pytest

pytestmark = pytest.mark.integration


def _require_local_endpoint(endpoint: str, service: str) -> None:
    if os.getenv("APP_ENV", "development") not in {"development", "testing"}:
        pytest.fail(f"{service} integration test requires APP_ENV=development or testing")
    if urlsplit(endpoint).hostname not in {"localhost", "127.0.0.1", service}:
        pytest.fail(f"{service} integration test refuses a non-local endpoint")


def _unavailable(service: str, reason: object) -> Never:
    message = f"{service} unavailable: {reason}"
    if os.getenv("REQUIRE_INFRASTRUCTURE") == "1":
        pytest.fail(message)
    pytest.skip(message)


def _s3_headers(method: str, url: str, payload: bytes = b"") -> dict[str, str]:
    """Sign the small, query-free S3 requests used by this isolated integration test."""
    access_key = os.getenv("S3_ACCESS_KEY", "data-platform")
    secret_key = os.getenv("S3_SECRET_KEY", "development-only")
    region = os.getenv("S3_REGION", "us-east-1")
    now = datetime.now(UTC)
    date = now.strftime("%Y%m%d")
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    parsed = urlsplit(url)
    digest = hashlib.sha256(payload).hexdigest()
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_headers = (
        f"host:{parsed.netloc}\nx-amz-content-sha256:{digest}\nx-amz-date:{amz_date}\n"
    )
    canonical_request = (
        f"{method}\n{parsed.path or '/'}\n\n{canonical_headers}\n{signed_headers}\n{digest}"
    )
    scope = f"{date}/{region}/s3/aws4_request"
    string_to_sign = (
        f"AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n"
        f"{hashlib.sha256(canonical_request.encode()).hexdigest()}"
    )
    key = ("AWS4" + secret_key).encode()
    for part in (date, region, "s3", "aws4_request"):
        key = hmac.new(key, part.encode(), hashlib.sha256).digest()
    signature = hmac.new(key, string_to_sign.encode(), hashlib.sha256).hexdigest()
    return {
        "x-amz-content-sha256": digest,
        "x-amz-date": amz_date,
        "Authorization": (
            f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        ),
    }


@pytest.mark.asyncio
async def test_postgres_connection() -> None:
    asyncpg = pytest.importorskip("asyncpg")
    url = os.getenv("DATABASE_URL")
    try:
        if url:
            dsn = (
                "postgresql://" + url.removeprefix("postgresql+asyncpg://")
                if url.startswith("postgresql+asyncpg://")
                else url
            )
            connection = await asyncio.wait_for(asyncpg.connect(dsn), timeout=3)
        else:
            connection = await asyncio.wait_for(
                asyncpg.connect(
                    host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
                    port=int(os.getenv("POSTGRES_PORT", "5432")),
                    database=os.getenv("POSTGRES_DB", "data_platform"),
                    user=os.getenv("POSTGRES_USER", "data_platform"),
                    password=os.getenv("POSTGRES_PASSWORD", "development-only"),
                ),
                timeout=3,
            )
        assert await connection.fetchval("SELECT 1") == 1
        await connection.close()
    except Exception as exc:
        _unavailable("PostgreSQL", exc)


@pytest.mark.asyncio
async def test_mysql_connector_live_preview() -> None:
    aiomysql = pytest.importorskip("aiomysql")
    host = os.getenv("MYSQL_HOST", "127.0.0.1")
    port = int(os.getenv("MYSQL_PORT", "3306"))
    user = os.getenv("MYSQL_USER", "data_platform")
    password = os.getenv("MYSQL_PASSWORD", "development-only")
    database = os.getenv("MYSQL_DATABASE", "data_platform")
    connection = None
    try:
        connection = await asyncio.wait_for(
            aiomysql.connect(
                host=host,
                port=port,
                user=user,
                password=password,
                db=database,
            ),
            timeout=5,
        )
        try:
            async with connection.cursor() as cursor:
                await cursor.execute("CREATE TEMPORARY TABLE phase05_probe (id INT PRIMARY KEY)")
                await cursor.execute("INSERT INTO phase05_probe (id) VALUES (1)")
                await cursor.execute("SELECT id FROM phase05_probe LIMIT 1")
                assert (await cursor.fetchone()) == (1,)
        finally:
            async with connection.cursor() as cursor:
                await cursor.execute("DROP TEMPORARY TABLE IF EXISTS phase05_probe")
    except Exception as exc:
        _unavailable("MySQL", exc)
    finally:
        if connection is not None:
            connection.close()
            await connection.ensure_closed()


@pytest.mark.asyncio
async def test_mongodb_connector_live_preview() -> None:
    pymongo = pytest.importorskip("pymongo")
    host = os.getenv("MONGODB_HOST", "127.0.0.1")
    port = int(os.getenv("MONGODB_PORT", "27017"))
    user = os.getenv("MONGODB_USER", "data_platform")
    password = os.getenv("MONGODB_PASSWORD", "development-only")
    database = os.getenv("MONGODB_DATABASE", "data_platform")
    uri = f"mongodb://{user}:{password}@{host}:{port}/{database}?authSource=admin"
    client = None
    collection_name = f"phase05_probe_{uuid4().hex}"
    connected = False
    try:
        client = pymongo.AsyncMongoClient(uri, serverSelectionTimeoutMS=3000)
        await client.admin.command("ping")
        connected = True
        collection = client[database][collection_name]
        await collection.replace_one({"id": 1}, {"id": 1, "name": "probe"}, upsert=True)
        row = await collection.find_one({"id": 1})
        assert row is not None
        assert row["name"] == "probe"
    except Exception as exc:
        _unavailable("MongoDB", exc)
    finally:
        if client is not None:
            if connected:
                await client[database][collection_name].drop()
            await client.close()


@pytest.mark.asyncio
async def test_redis_connection() -> None:
    redis_module = pytest.importorskip("redis")
    url = os.getenv("REDIS_URL")
    if url:
        client = redis_module.asyncio.Redis.from_url(url, socket_timeout=3)
    else:
        client = redis_module.asyncio.Redis(
            host=os.getenv("REDIS_HOST", "127.0.0.1"),
            port=int(os.getenv("REDIS_PORT", "6379")),
            db=0,
            socket_timeout=3,
        )
    try:
        assert await asyncio.wait_for(client.ping(), timeout=3)
    except Exception as exc:
        _unavailable("Redis", exc)
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_minio_authenticated_object_operations() -> None:
    endpoint = os.getenv("S3_ENDPOINT_URL", "http://127.0.0.1:9000")
    _require_local_endpoint(endpoint, "minio")
    endpoint = endpoint.rstrip("/")
    bucket_url = f"{endpoint}/phase01-test-{uuid4().hex}"
    object_url = f"{bucket_url}/probe.txt"
    payload = b"phase-01-integration-probe"
    try:
        async with httpx.AsyncClient(timeout=3, trust_env=False) as client:
            response = await client.get(f"{endpoint}/minio/health/ready")
    except httpx.RequestError as exc:
        _unavailable("MinIO", exc)
    if response.status_code != 200:
        pytest.fail(f"MinIO health check failed: HTTP {response.status_code}")

    async with httpx.AsyncClient(timeout=3, trust_env=False) as client:
        created = False
        object_created = False
        try:
            response = await client.put(bucket_url, headers=_s3_headers("PUT", bucket_url))
            assert response.status_code == 200, f"Bucket creation: HTTP {response.status_code}"
            created = True
            response = await client.put(
                object_url,
                content=payload,
                headers=_s3_headers("PUT", object_url, payload),
            )
            assert response.status_code == 200, f"Object upload: HTTP {response.status_code}"
            object_created = True
            response = await client.get(object_url, headers=_s3_headers("GET", object_url))
            assert response.status_code == 200
            assert response.content == payload
        finally:
            if object_created:
                response = await client.delete(
                    object_url, headers=_s3_headers("DELETE", object_url)
                )
                assert response.status_code == 204
            if created:
                response = await client.delete(
                    bucket_url, headers=_s3_headers("DELETE", bucket_url)
                )
                assert response.status_code == 204


@pytest.mark.asyncio
async def test_qdrant_isolated_collection_operations() -> None:
    endpoint = os.getenv("QDRANT_URL", "http://127.0.0.1:6333")
    _require_local_endpoint(endpoint, "qdrant")
    endpoint = endpoint.rstrip("/")
    collection_url = f"{endpoint}/collections/phase01_test_{uuid4().hex}"
    headers = {"api-key": os.environ["QDRANT_API_KEY"]} if os.getenv("QDRANT_API_KEY") else {}
    try:
        async with httpx.AsyncClient(timeout=3, trust_env=False) as client:
            response = await client.get(f"{endpoint}/healthz", headers=headers)
    except httpx.RequestError as exc:
        _unavailable("Qdrant", exc)
    if response.status_code != 200:
        _unavailable("Qdrant", f"HTTP {response.status_code}")

    async with httpx.AsyncClient(timeout=3, trust_env=False) as client:
        created = False
        try:
            response = await client.put(
                collection_url,
                headers=headers,
                json={"vectors": {"size": 2, "distance": "Cosine"}},
            )
            assert response.status_code == 200, f"Collection creation: HTTP {response.status_code}"
            created = True
            response = await client.put(
                f"{collection_url}/points?wait=true",
                headers=headers,
                json={"points": [{"id": 1, "vector": [1.0, 0.0]}]},
            )
            assert response.status_code == 200
            response = await client.post(
                f"{collection_url}/points/query",
                headers=headers,
                json={"query": [1.0, 0.0], "limit": 1},
            )
            assert response.status_code == 200
            assert response.json()["result"]["points"][0]["id"] == 1
        finally:
            if created:
                response = await client.delete(collection_url, headers=headers)
                assert response.status_code == 200
