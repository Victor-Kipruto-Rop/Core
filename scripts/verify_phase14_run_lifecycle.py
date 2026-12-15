"""Exercise failed and cancelled pipeline workers on disposable infrastructure."""

import asyncio
import hashlib
import hmac
import json
import os
import secrets
import tempfile
import uuid
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from sqlalchemy import select


async def main() -> None:
    database_url = os.environ.get("PHASE14_TEST_DATABASE_URL")
    if not database_url:
        raise SystemExit("Set PHASE14_TEST_DATABASE_URL to a disposable PostgreSQL database")
    parsed = urlsplit(database_url)
    if parsed.hostname not in {"127.0.0.1", "localhost"} or parsed.path != "/phase14_test":
        raise SystemExit("Lifecycle acceptance requires localhost/phase14_test")

    with tempfile.TemporaryDirectory(prefix="core-phase14-lifecycle-") as directory:
        root = Path(directory)
        sources = root / "sources"
        sources.mkdir()
        (sources / "synthetic.csv").write_text("record_id,value\n1,synthetic\n")
        dagster = root / "dagster"
        dagster.mkdir()
        (dagster / "dagster.yaml").write_text("telemetry:\n  enabled: false\n")
        os.environ.update(
            {
                "DATABASE_URL": database_url,
                "CONNECTOR_FILE_ROOT": str(sources),
                "RAW_STORAGE_PATH": str(root / "raw"),
                "RAW_STORAGE_BACKEND": "local",
                "DAGSTER_HOME": str(dagster),
                "ORCHESTRATION_EXECUTION_MODE": "single_host",
                "API_KEY_DIGEST_SECRET": secrets.token_urlsafe(48),
            }
        )

        from platform_api.database.engine import SessionFactory, engine
        from platform_api.main import app
        from platform_api.models.auth import ApiKey, ApiKeyPermission, Permission
        from platform_api.models.connector import Connector, DataSource
        from platform_api.models.core import Workspace
        from platform_api.models.pipeline import Pipeline, PipelineRun, PipelineVersion
        from platform_api.orchestration.executor import execute_pipeline_run
        from platform_api.orchestration.templates import build_template_definition

        async with SessionFactory() as session:
            workspace = Workspace(
                name="Phase 14 lifecycle acceptance",
                slug=f"phase14-lifecycle-{uuid.uuid4().hex[:16]}",
            )
            connector = await session.scalar(select(Connector).where(Connector.key == "csv"))
            if connector is None:
                connector = Connector(
                    key="csv", name="CSV", category="file", status="implemented", version="1"
                )
                session.add(connector)
            session.add(workspace)
            await session.flush()
            permission = await session.scalar(
                select(Permission).where(Permission.key == "pipelines.execute")
            )
            if permission is None:
                permission = Permission(
                    key="pipelines.execute",
                    name="Execute pipelines",
                    resource_type="pipelines",
                    action="execute",
                    created_at=datetime.now(UTC),
                )
                session.add(permission)
                await session.flush()
            raw_api_key = secrets.token_urlsafe(48)
            key = ApiKey(
                workspace_id=workspace.id,
                name="Disposable Phase 14 lifecycle key",
                key_prefix=raw_api_key[:12],
                key_hash=hmac.new(
                    os.environ["API_KEY_DIGEST_SECRET"].encode(),
                    raw_api_key.encode(),
                    hashlib.sha256,
                ).hexdigest(),
                status="active",
                created_at=datetime.now(UTC),
            )
            session.add(key)
            await session.flush()
            session.add(
                ApiKeyPermission(
                    api_key_id=key.id,
                    permission_id=permission.id,
                    created_at=datetime.now(UTC),
                )
            )
            run_ids: dict[str, uuid.UUID] = {}
            for scenario, path in (
                ("failure", "missing.csv"),
                ("cancellation", "synthetic.csv"),
            ):
                source = DataSource(
                    workspace_id=workspace.id,
                    connector_id=connector.id,
                    name=f"Synthetic {scenario}",
                    configuration={"path": path},
                    status="active",
                )
                session.add(source)
                await session.flush()
                definition = build_template_definition("source-health-check", str(source.id))
                pipeline = Pipeline(
                    workspace_id=workspace.id,
                    name=f"Synthetic {scenario}",
                    status="draft",
                )
                session.add(pipeline)
                await session.flush()
                version = PipelineVersion(
                    workspace_id=workspace.id,
                    pipeline_id=pipeline.id,
                    version_number=1,
                    definition=definition,
                    configuration_hash=hashlib.sha256(
                        json.dumps(definition, sort_keys=True).encode()
                    ).hexdigest(),
                )
                session.add(version)
                await session.flush()
                pipeline.current_version_id = version.id
                pipeline.published_version_id = version.id
                pipeline.status = "published"
                run = PipelineRun(
                    workspace_id=workspace.id,
                    pipeline_id=pipeline.id,
                    pipeline_version_id=version.id,
                    trigger_type="manual",
                    status="queued",
                    timeout_seconds=300,
                    max_attempts=1,
                    execution_parameters={},
                    metadata_={},
                )
                session.add(run)
                await session.flush()
                run_ids[scenario] = run.id
            await session.commit()

        failure_exception: str | None = None
        try:
            await execute_pipeline_run(run_ids["failure"], worker_id="phase14-lifecycle")
        except Exception as exc:
            failure_exception = type(exc).__name__

        cancellation = asyncio.create_task(
            execute_pipeline_run(run_ids["cancellation"], worker_id="phase14-lifecycle")
        )
        cancellation_response: dict[str, object] | None = None
        for _ in range(100):
            async with SessionFactory() as session:
                run = await session.get(PipelineRun, run_ids["cancellation"])
                if run is not None and run.status == "running":
                    break
            await asyncio.sleep(0.1)
        else:
            raise RuntimeError("Cancellation run did not start")
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://phase14.local",
            timeout=30,
        ) as client:
            cancel_path = (
                f"/api/v1/workspaces/{workspace.id}/pipeline-runs/{run_ids['cancellation']}/cancel"
            )
            rejected = await client.post(
                cancel_path,
                headers={"X-API-Key": secrets.token_urlsafe(48)},
            )
            assert rejected.status_code == 401
            response = await client.post(
                cancel_path,
                headers={"X-API-Key": raw_api_key},
            )
            response.raise_for_status()
            cancellation_response = response.json()
            assert cancellation_response["data"]["cancellation_requested"] is True
        cancellation_exception: str | None = None
        try:
            await cancellation
        except Exception as exc:
            cancellation_exception = type(exc).__name__

        results: dict[str, dict[str, str | None]] = {}
        async with SessionFactory() as session:
            for scenario, run_id in run_ids.items():
                run = await session.get(PipelineRun, run_id)
                assert run is not None
                results[scenario] = {"status": run.status, "error_code": run.error_code}
        print(
            json.dumps(
                {
                    "runs": results,
                    "worker_exceptions": {
                        "failure": failure_exception,
                        "cancellation": cancellation_exception,
                    },
                    "authenticated_http_cancel": cancellation_response["data"]
                    if cancellation_response
                    else None,
                },
                indent=2,
            )
        )
        await engine.dispose()
        if results["failure"] != {
            "status": "failed",
            "error_code": "TASK_EXECUTION_FAILED",
        }:
            raise SystemExit("The failed-source run did not persist the expected failure")
        if results["cancellation"] != {
            "status": "cancelled",
            "error_code": "CANCELLED",
        }:
            raise SystemExit("The cancellation run did not persist the expected status")


if __name__ == "__main__":
    asyncio.run(main())
