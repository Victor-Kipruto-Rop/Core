from unittest.mock import AsyncMock

import pytest
from platform_api import seed


class SeedSession:
    def __init__(self) -> None:
        self.added: list[object] = []
        self.commits = 0

    async def scalar(self, _statement: object) -> None:
        return None

    def add(self, row: object) -> None:
        self.added.append(row)

    async def flush(self) -> None:
        return None

    async def commit(self) -> None:
        self.commits += 1


class SeedSessionContext:
    def __init__(self, session: SeedSession) -> None:
        self.session = session

    async def __aenter__(self) -> SeedSession:
        return self.session

    async def __aexit__(self, *_args: object) -> None:
        return None


@pytest.mark.asyncio
async def test_seed_creates_development_permissions_roles_connectors_and_workspace(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setattr(seed, "SessionFactory", lambda: SeedSessionContext(session))
    monkeypatch.setattr(seed, "dispose_engine", AsyncMock())
    from platform_shared import get_settings

    get_settings.cache_clear()
    global session
    session = SeedSession()
    await seed.seed()

    assert session.commits == 1
    assert session.added


def test_api_module_entry_runs_uvicorn(monkeypatch: pytest.MonkeyPatch) -> None:
    import runpy

    import uvicorn

    called: dict[str, object] = {}

    def run(app: str, **kwargs: object) -> None:
        called["app"] = app
        called.update(kwargs)

    monkeypatch.setattr(uvicorn, "run", run)
    runpy.run_module("platform_api.__main__", run_name="__main__")
    assert called["app"] == "platform_api.main:app"


def test_celery_step_worker_entry_requires_distributed_mode(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import importlib

    monkeypatch.setenv("ORCHESTRATION_EXECUTION_MODE", "distributed")
    monkeypatch.setenv("RAW_STORAGE_BACKEND", "s3")
    monkeypatch.setenv("DAGSTER_S3_BUCKET", "test-dagster")
    from platform_shared import get_settings

    get_settings.cache_clear()
    module = importlib.import_module("platform_api.orchestration.celery_steps")
    assert module.app is not None
