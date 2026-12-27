import runpy
from pathlib import Path

import httpx
import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/private-staging-load.py"
namespace = runpy.run_path(str(SCRIPT))
config = namespace["config"]
measure_stage = namespace["measure_stage"]
preflight = namespace["preflight"]
WORKSPACE = "00000000-0000-4000-8000-000000000001"
URL = f"https://api.core.test/api/v1/workspaces/{WORKSPACE}"


def environment() -> dict[str, str]:
    return {
        "CORE_STAGE_LOAD_ACCEPTANCE": "1",
        "CORE_STAGE_API_ORIGIN": "https://api.core.test",
        "CORE_STAGE_WORKSPACE_ID": WORKSPACE,
        "CORE_STAGE_LOAD_KEY": "dp_fixture_" + "a" * 40,
    }


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("CORE_STAGE_LOAD_ACCEPTANCE", "0"),
        ("CORE_STAGE_API_ORIGIN", "https://api.pesaguard.co.ke"),
        ("CORE_STAGE_API_ORIGIN", "http://api.core.test"),
        ("CORE_STAGE_API_ORIGIN", "https://api.core.test/path"),
        ("CORE_STAGE_API_ORIGIN", "https://api.core.test\n"),
        ("CORE_STAGE_WORKSPACE_ID", "foreign"),
        ("CORE_STAGE_LOAD_KEY", ""),
    ],
)
def test_load_requires_private_synthetic_configuration(key: str, value: str) -> None:
    with pytest.raises(ValueError):
        config({**environment(), key: value})


async def test_measures_real_request_flow_using_mock_transport() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        assert request.method == "GET"
        path = request.url.path.rsplit("/", 1)[1]
        if path == "context":
            data = {
                "workspace_id": WORKSPACE,
                "role": "api_key",
                "permissions": ["workspace.read", "datasets.read", "pipelines.read"],
            }
        elif path == "summary":
            data = {"datasets": 1, "pipelines": 1, "pipeline_runs": 0, "failed_runs": 0}
        else:
            data = [{"workspace_id": WORKSPACE}]
        return httpx.Response(200, json={"data": data})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        await preflight(client, URL, WORKSPACE)
        result = await measure_stage(client, URL, WORKSPACE, 3, 6)
    assert result["successful_requests"] == 6
    assert result["failed_requests"] == result["not_started"] == 0
    assert len(requests) == 7


async def test_stops_new_requests_after_failure() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await measure_stage(client, URL, WORKSPACE, 1, 30)
        with pytest.raises(ValueError):
            await measure_stage(client, URL, WORKSPACE, 100, 30)
    assert result["attempted_requests"] == 1
    assert result["failed_requests"] == 1
    assert result["not_started"] == 29


async def test_rejects_excess_key_permissions() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": {
                    "workspace_id": WORKSPACE,
                    "role": "api_key",
                    "permissions": [
                        "workspace.read",
                        "pipelines.read",
                        "datasets.read",
                        "pipelines.execute",
                    ],
                }
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ValueError):
            await preflight(client, URL, WORKSPACE)
