"""Bounded authenticated read load for an approved private synthetic Core staging API."""

import asyncio
import json
import math
import os
import re
import ssl
import time
from collections.abc import Mapping
from typing import cast
from urllib.parse import urlsplit
from uuid import UUID

import httpx

PERMISSIONS = {"workspace.read", "datasets.read", "pipelines.read"}
STAGES = (1, 3, 5)
PATHS = ("summary", "datasets?page=1&page_size=5", "pipelines?page=1&page_size=5")
REQUESTS_PER_STAGE = 30


def config(env: Mapping[str, str]) -> tuple[str, str, str]:
    origin = env.get("CORE_STAGE_API_ORIGIN", "")
    key = env.get("CORE_STAGE_LOAD_KEY", "")
    workspace = env.get("CORE_STAGE_WORKSPACE_ID", "")
    if env.get("CORE_STAGE_LOAD_ACCEPTANCE") != "1":
        raise ValueError("Explicit synthetic staging acceptance required")
    if (
        not re.fullmatch(r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+test", origin)
        or urlsplit(origin).geturl() != origin
        or len(origin) > 261
    ):
        raise ValueError("Expected canonical private HTTPS origin")
    if str(UUID(workspace)) != workspace or not key.startswith("dp_") or len(key) < 32:
        raise ValueError("Missing synthetic workspace or scoped key")
    return origin, workspace, key


async def read(client: httpx.AsyncClient, url: str, workspace: str, path: str) -> bool:
    try:
        response = await client.get(url + "/" + path)
        if response.status_code != 200:
            return False
        data = response.json()["data"]
        if path == "summary":
            return all(
                isinstance(data.get(field), int) and data[field] >= 0
                for field in ("datasets", "pipelines", "pipeline_runs", "failed_runs")
            )
        return isinstance(data, list) and all(
            isinstance(item, dict)
            and cast(dict[str, object], item).get("workspace_id") == workspace
            for item in cast(list[object], data)
        )
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError):
        return False


async def preflight(client: httpx.AsyncClient, url: str, workspace: str) -> None:
    response = await client.get(url + "/context")
    if response.status_code != 200:
        raise ValueError("Scoped staging context unavailable")
    data = response.json()["data"]
    if (
        data.get("workspace_id") != workspace
        or data.get("role") != "api_key"
        or set(data.get("permissions", [])) != PERMISSIONS
    ):
        raise ValueError("Unexpected workspace, principal or permissions")


async def measure_stage(
    client: httpx.AsyncClient,
    url: str,
    workspace: str,
    concurrency: int,
    requests: int = REQUESTS_PER_STAGE,
) -> dict[str, object]:
    if concurrency not in STAGES or not 1 <= requests <= REQUESTS_PER_STAGE:
        raise ValueError("Load exceeds the bounded acceptance profile")
    pending = iter(range(requests))
    samples: list[float] = []
    errors = 0
    stopped = asyncio.Event()

    async def worker() -> None:
        nonlocal errors
        while not stopped.is_set():
            index = next(pending, None)
            if index is None:
                return
            start = time.perf_counter()
            okay = await read(client, url, workspace, PATHS[index % len(PATHS)])
            samples.append(time.perf_counter() - start)
            if not okay:
                errors += 1
                stopped.set()
            await asyncio.sleep(0.1)

    started = time.perf_counter()
    await asyncio.gather(*(worker() for _ in range(concurrency)))
    elapsed = time.perf_counter() - started
    ordered = sorted(samples)
    p95 = ordered[math.ceil(0.95 * len(ordered)) - 1]
    return {
        "concurrent_users": concurrency,
        "planned_requests": requests,
        "attempted_requests": len(samples),
        "not_started": requests - len(samples),
        "successful_requests": len(samples) - errors,
        "failed_requests": errors,
        "p95_seconds": round(p95, 6),
        "elapsed_seconds": round(elapsed, 6),
        "successful_requests_per_second": round((len(samples) - errors) / elapsed, 3),
    }


async def main() -> int:
    try:
        origin, workspace, key = config(os.environ)
        ca = os.environ.get("CORE_STAGE_CA_FILE")
        tls = ssl.create_default_context(cafile=ca)
        url = f"{origin}/api/v1/workspaces/{workspace}"
        async with httpx.AsyncClient(
            headers={"X-API-Key": key},
            timeout=5.0,
            limits=httpx.Limits(max_connections=max(STAGES)),
            verify=tls,
            follow_redirects=False,
            trust_env=False,
        ) as client:
            await preflight(client, url, workspace)
            for concurrency in STAGES:
                result = await measure_stage(client, url, workspace, concurrency)
                print(json.dumps(result), flush=True)
                if result["failed_requests"] or result["not_started"]:
                    return 1
        return 0
    except (ValueError, OSError, TypeError, KeyError, AttributeError, httpx.HTTPError):
        # Do not output URLs, request headers, keys or response bodies.
        print("FAIL: private staging load configuration, context or request rejected")
        return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
