from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints.datasets import get_dataset_lineage
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ClauseElement


@pytest.mark.asyncio
async def test_dataset_lineage_uses_real_workspace_scoped_processing_and_versions() -> None:
    workspace_id = uuid4()
    dataset_id = uuid4()
    processing_id = uuid4()
    version_id = uuid4()
    dataset = SimpleNamespace(
        id=dataset_id,
        workspace_id=workspace_id,
        name="orders",
        data_source_id=None,
    )
    processing_run = SimpleNamespace(
        id=processing_id,
        workspace_id=workspace_id,
        dataset_id=dataset_id,
        name="Normalize orders",
        transform_contract={
            "operations": [{"op": "rename", "from": "customer_email", "to": "email_address"}]
        },
        status="completed",
        valid_record_count=12,
        completed_at=datetime(2026, 1, 1, tzinfo=UTC),
        output_uri="processing/run-1/valid.parquet",
    )
    version = SimpleNamespace(
        id=version_id,
        workspace_id=workspace_id,
        dataset_id=dataset_id,
        version_number=2,
        storage_uri="processing/run-1/valid.parquet",
        pipeline_run_id=None,
        publication_status="COMMITTED",
        manifest_reference="private/version-manifest.json",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    statements: list[str] = []

    class Rows:
        def __init__(self, rows: list[object]) -> None:
            self.rows = rows

        def __iter__(self):
            return iter(self.rows)

    class Result:
        def __init__(self, rows: list[object]) -> None:
            self.rows = rows

        def scalars(self) -> Rows:
            return Rows(self.rows)

        def all(self) -> list[object]:
            return self.rows

    class Session:
        async def scalar(self, _statement: ClauseElement) -> object:
            return dataset

        async def execute(self, statement: ClauseElement) -> Result:
            statements.append(str(statement.compile(dialect=postgresql.dialect())))
            if len(statements) == 1:
                return Result([processing_run])
            return Result([(version, None, None, None)])

    context = WorkspaceContext(
        principal=Principal("actor", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=None,
        permissions=frozenset({"datasets.read"}),
        correlation_id="lineage-test",
    )
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "lineage-test"},
        }
    )

    response = await get_dataset_lineage(
        workspace_id,
        dataset_id,
        request,
        context,
        cast(AsyncSession, Session()),
    )

    nodes = cast(list[dict[str, object]], response["data"]["nodes"])
    edges = cast(list[dict[str, object]], response["data"]["edges"])
    assert {node["id"] for node in nodes} == {
        str(dataset_id),
        str(processing_id),
        str(version_id),
        f"{processing_id}:input:customer_email",
        f"{processing_id}:output:email_address",
        f"{version_id}:manifest",
    }
    assert {(edge["source"], edge["target"], edge["type"]) for edge in edges} == {
        (str(processing_id), str(version_id), "produced"),
        (str(version_id), str(dataset_id), "version_of"),
        (f"{processing_id}:input:customer_email", str(processing_id), "input_column"),
        (str(processing_id), f"{processing_id}:output:email_address", "output_column"),
        (str(version_id), f"{version_id}:manifest", "has_manifest"),
    }
    assert {node["label"] for node in nodes if node["type"] == "dataset_column"} == {
        "customer_email",
        "email_address",
    }
    assert len(statements) == 2
    assert all("workspace_id" in statement for statement in statements)
    assert all("processing/run-1/valid.parquet" not in repr(node) for node in nodes)
    assert all("private/version-manifest.json" not in repr(node) for node in nodes)
