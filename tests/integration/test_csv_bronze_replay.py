"""Exercise the CSV ingestion runtime against PostgreSQL and isolated Bronze storage."""

import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from platform_api.connectors import runtime
from platform_api.connectors.files import CsvConnector
from platform_api.connectors.storage import LocalRawObjectStore
from platform_api.database.engine import SessionFactory
from platform_api.models.connector import Connector, DataSource
from platform_api.models.core import Workspace
from platform_api.models.ingestion import (
    IngestionBatch,
    IngestionRun,
    RawObjectManifest,
    SchemaVersion,
)
from platform_api.models.pipeline import Checkpoint
from platform_shared import get_settings
from sqlalchemy import delete, select

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("REQUIRE_INFRASTRUCTURE") != "1",
        reason="Use REQUIRE_INFRASTRUCTURE=1 with the isolated Core PostgreSQL fixtures.",
    ),
]


@pytest.mark.asyncio
async def test_csv_bronze_replay_and_file_failure(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    settings = get_settings()
    database_host = urlsplit(settings.resolved_database_url).hostname
    if settings.app_env not in {"development", "testing"} or database_host not in {
        "localhost",
        "127.0.0.1",
        "::1",
    }:
        pytest.fail("CSV Bronze acceptance requires an isolated local PostgreSQL fixture.")
    workspace_id = uuid4()
    connector_id = uuid4()
    source_id = uuid4()
    fixtures = tmp_path / "inputs"
    fixtures.mkdir()
    csv_path = fixtures / "orders.csv"
    csv_path.write_text("order_id,amount\n1,250\n2,400\n", encoding="utf-8")
    storage = LocalRawObjectStore(tmp_path / "bronze")
    settings = settings.model_copy(update={"connector_file_root": str(fixtures)})
    monkeypatch.setattr("platform_api.connectors.files.get_settings", lambda: settings)
    monkeypatch.setattr(runtime, "get_raw_object_store", lambda: storage)
    async with SessionFactory() as session:
        try:
            session.add_all(
                [
                    Workspace(id=workspace_id, name="CSV fixture", slug=f"csv-{workspace_id.hex}"),
                    Connector(
                        id=connector_id, key=f"csv-{connector_id.hex}", name="CSV", category="file"
                    ),
                ]
            )
            await session.flush()
            source = DataSource(
                id=source_id,
                workspace_id=workspace_id,
                connector_id=connector_id,
                name="Orders",
                configuration={"path": "orders.csv"},
            )
            session.add(source)
            await session.flush()
            for expected_records in (2, 0):
                run = IngestionRun(
                    workspace_id=workspace_id,
                    data_source_id=source_id,
                    mode="full_refresh",
                )
                session.add(run)
                await session.commit()
                result = await runtime.execute_sync(
                    session,
                    workspace_id,
                    source,
                    CsvConnector(source.configuration),
                    run,
                    limit=None,
                    batch_size=1,
                )
                assert result.status == "succeeded"
                assert result.records_extracted == expected_records
                assert result.batches_written == expected_records

            batches = list(
                await session.scalars(
                    select(IngestionBatch).where(IngestionBatch.data_source_id == source_id)
                )
            )
            assert {batch.payload[0]["order_id"] for batch in batches} == {"1", "2"}
            manifests = list(
                await session.scalars(
                    select(RawObjectManifest).where(RawObjectManifest.data_source_id == source_id)
                )
            )
            assert len(manifests) == len(batches) == 2
            assert {batch.raw_manifest_id for batch in batches} == {
                manifest.id for manifest in manifests
            }
            for manifest in manifests:
                assert manifest.workspace_id == workspace_id
                assert await storage.verify(manifest.object_key, manifest.checksum_sha256)
            schemas = list(
                await session.scalars(
                    select(SchemaVersion).where(SchemaVersion.data_source_id == source_id)
                )
            )
            assert [item.version for item in schemas] == [1]
            checkpoint = await session.scalar(
                select(Checkpoint).where(Checkpoint.data_source_id == source_id)
            )
            assert checkpoint is not None
            prior_checkpoint_version = checkpoint.version
            last_success = source.last_successful_sync_at

            csv_path.unlink()
            failed = IngestionRun(
                workspace_id=workspace_id,
                data_source_id=source_id,
                mode="full_refresh",
            )
            session.add(failed)
            await session.commit()
            result = await runtime.execute_sync(
                session,
                workspace_id,
                source,
                CsvConnector(source.configuration),
                failed,
                limit=None,
                batch_size=1,
            )
            assert (result.status, result.error_code) == ("failed", "FILE_NOT_FOUND")
            assert result.completed_at is not None
            assert result.records_extracted == 0
            await session.refresh(source)
            await session.refresh(checkpoint)
            assert checkpoint.version == prior_checkpoint_version
            assert source.last_successful_sync_at == last_success
        finally:
            await session.rollback()
            await session.execute(delete(Workspace).where(Workspace.id == workspace_id))
            await session.execute(delete(Connector).where(Connector.id == connector_id))
            await session.commit()
