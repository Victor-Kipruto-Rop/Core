"""Run each shipped pipeline template against isolated CSV and PostgreSQL resources."""

import asyncio
import hashlib
import json
import os
import tempfile
import uuid
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import select


async def main() -> None:
    database_url = os.environ.get("PHASE14_TEST_DATABASE_URL")
    if not database_url:
        raise SystemExit("Set PHASE14_TEST_DATABASE_URL to a disposable PostgreSQL database")
    parsed = urlsplit(database_url)
    if parsed.hostname not in {"127.0.0.1", "localhost"} or parsed.path != "/phase14_test":
        raise SystemExit("Template acceptance requires localhost/phase14_test")

    with tempfile.TemporaryDirectory(prefix="core-phase14-template-") as directory:
        root = Path(directory)
        sources = root / "sources"
        sources.mkdir()
        (sources / "synthetic.csv").write_text("record_id,value\n1,synthetic\n2,verified\n")
        dagster = root / "dagster"
        dagster.mkdir()
        os.environ.update(
            {
                "DATABASE_URL": database_url,
                "CONNECTOR_FILE_ROOT": str(sources),
                "RAW_STORAGE_PATH": str(root / "raw"),
                "RAW_STORAGE_BACKEND": "local",
                "DAGSTER_HOME": str(dagster),
                "ORCHESTRATION_EXECUTION_MODE": "single_host",
            }
        )

        from platform_api.database.engine import SessionFactory, engine
        from platform_api.models.connector import Connector, DataSource
        from platform_api.models.core import Workspace
        from platform_api.models.pipeline import Pipeline, PipelineRun, PipelineVersion
        from platform_api.orchestration.dag import validate_definition
        from platform_api.orchestration.executor import execute_pipeline_run
        from platform_api.orchestration.templates import (
            PIPELINE_TEMPLATES,
            build_template_definition,
        )

        results: list[dict[str, object]] = []
        async with SessionFactory() as session:
            workspace = Workspace(
                name="Phase 14 template acceptance",
                slug=f"phase14-template-{uuid.uuid4().hex[:16]}",
            )
            connector = await session.scalar(select(Connector).where(Connector.key == "csv"))
            if connector is None:
                connector = Connector(
                    key="csv", name="CSV", category="file", status="implemented", version="1"
                )
                session.add(connector)
            session.add(workspace)
            await session.flush()
            source = DataSource(
                workspace_id=workspace.id,
                connector_id=connector.id,
                name="Synthetic CSV",
                configuration={"path": "synthetic.csv"},
                status="active",
            )
            session.add(source)
            await session.commit()

            run_ids: list[tuple[str, uuid.UUID]] = []
            selected_key = os.environ.get("PHASE14_TEMPLATE_KEY")
            for template in PIPELINE_TEMPLATES:
                if selected_key and template.key != selected_key:
                    continue
                definition = build_template_definition(template.key, str(source.id))
                assert len(validate_definition(definition)) == len(template.node_types)
                pipeline = Pipeline(
                    workspace_id=workspace.id, name=f"Synthetic {template.key}", status="draft"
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
                await session.commit()
                run_ids.append((template.key, run.id))

        for key, run_id in run_ids:
            await execute_pipeline_run(run_id, worker_id="phase14-isolated-test")
            async with SessionFactory() as session:
                run = await session.get(PipelineRun, run_id)
                assert run is not None
                results.append(
                    {
                        "template": key,
                        "status": run.status,
                        "records_extracted": run.records_extracted,
                        "error_code": run.error_code,
                    }
                )
        print(json.dumps(results, indent=2))
        await engine.dispose()
        if not all(result["status"] == "succeeded" for result in results):
            raise SystemExit("One or more templates failed isolated execution")


if __name__ == "__main__":
    asyncio.run(main())
