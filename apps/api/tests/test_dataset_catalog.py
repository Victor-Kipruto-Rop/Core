from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints.datasets import (
    DatasetCatalogUpdate,
    list_dataset_versions,
    list_datasets,
    update_dataset_catalog,
)
from platform_api.core.auth import Principal
from platform_api.core.exceptions import ResourceNotFound
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.audit import AuditLog
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ClauseElement


def _request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "PATCH",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "catalog-test"},
        }
    )


def _context(workspace_id: object) -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("actor", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=None,
        permissions=frozenset({"datasets.update"}),
        correlation_id="catalog-test",
    )


@pytest.mark.asyncio
async def test_catalog_metadata_update_is_scoped_and_audited() -> None:
    workspace_id = uuid4()
    dataset_id = uuid4()
    dataset = SimpleNamespace(
        id=dataset_id,
        workspace_id=workspace_id,
        name="orders",
        description="Daily order exports",
        business_domain=None,
        catalog_tags=[],
        classification="internal",
        dataset_type="tabular",
        storage_layer="silver",
        data_source_id=None,
        schema_definition={"type": "object"},
        record_count=3,
        size_bytes=128,
        status="ready",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
        updated_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    statement_holder: dict[str, ClauseElement] = {}

    class Session:
        def __init__(self) -> None:
            self.rows: list[object] = []

        async def scalar(self, statement: ClauseElement) -> object:
            statement_holder["statement"] = statement
            return dataset

        def add(self, row: object) -> None:
            self.rows.append(row)

        async def commit(self) -> None:
            return None

    session = Session()
    response = await update_dataset_catalog(
        workspace_id,
        dataset_id,
        DatasetCatalogUpdate(business_domain="Finance", catalog_tags=["finance", "critical"]),
        _request(),
        _context(workspace_id),
        cast(AsyncSession, session),
    )

    statement = statement_holder["statement"]
    assert "datasets.workspace_id" in str(statement)
    assert "datasets.id" in str(statement)
    assert dataset.business_domain == "Finance"
    assert dataset.catalog_tags == ["finance", "critical"]
    audit = next(row for row in session.rows if isinstance(row, AuditLog))
    assert audit.action == "dataset.catalog_metadata_updated"
    assert audit.metadata_["fields"] == ["business_domain", "catalog_tags"]
    response_data = cast(dict[str, object], response["data"])
    assert response_data["business_domain"] == "Finance"


@pytest.mark.asyncio
async def test_catalog_metadata_update_hides_datasets_outside_workspace() -> None:
    class Session:
        async def scalar(self, _statement: ClauseElement) -> None:
            return None

    with pytest.raises(ResourceNotFound):
        await update_dataset_catalog(
            uuid4(),
            uuid4(),
            DatasetCatalogUpdate(description="Updated description"),
            _request(),
            _context(uuid4()),
            cast(AsyncSession, Session()),
        )


@pytest.mark.asyncio
async def test_dataset_search_is_workspace_scoped_and_uses_catalog_metadata() -> None:
    workspace_id = uuid4()
    dataset = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        name="orders",
        description="Daily order exports",
        business_domain="Finance",
        catalog_tags=["finance"],
        dataset_type="tabular",
        storage_layer="silver",
        data_source_id=None,
        schema_definition={"properties": {"customer_email": {"type": "string"}}},
        record_count=3,
        size_bytes=128,
        classification="confidential",
        status="ready",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
        updated_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    statements: list[str] = []

    class Result:
        def scalars(self) -> list[object]:
            return [dataset]

        def scalar_one(self) -> int:
            return 1

    class Session:
        async def execute(self, statement: ClauseElement) -> Result:
            statements.append(str(statement.compile(dialect=postgresql.dialect())))
            return Result()

    response = await list_datasets(
        workspace_id,
        _request(),
        _context(workspace_id),
        1,
        25,
        "customer_email",
        "Finance",
        "confidential",
        "ready",
        cast(AsyncSession, Session()),
    )

    response_data = cast(list[dict[str, object]], response["data"])
    pagination = cast(dict[str, object], response["pagination"])
    assert response_data[0]["catalog_tags"] == ["finance"]
    assert pagination["total_items"] == 1
    assert len(statements) == 2
    for statement in statements:
        assert "datasets.workspace_id" in statement
        assert "datasets.catalog_search_vector" in statement
        assert "datasets.business_domain" in statement
        assert "datasets.classification" in statement
    assert "datasets.catalog_tags" in statements[0]
    assert "datasets.schema_definition" in statements[0]


@pytest.mark.asyncio
async def test_dataset_version_list_exposes_safe_profile_metadata() -> None:
    workspace_id = uuid4()
    dataset_id = uuid4()
    profile = {
        "profile_version": 1,
        "record_count": 1,
        "column_count": 1,
        "columns": [
            {
                "name": "email",
                "schema": {"type": "string"},
                "missing_count": 0,
                "null_count": 0,
                "non_null_count": 1,
                "observed_types": ["string"],
            }
        ],
    }
    dataset = SimpleNamespace(id=dataset_id)
    version = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        dataset_id=dataset_id,
        version_number=2,
        pipeline_run_id=None,
        schema_definition={"type": "object"},
        profile_summary=profile,
        checksum="checksum",
        record_count=1,
        size_bytes=64,
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    prior_version = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        dataset_id=dataset_id,
        version_number=1,
        pipeline_run_id=None,
        schema_definition={"type": "object", "properties": {"email": {"type": "string"}}},
        profile_summary={},
        checksum="prior-checksum",
        record_count=1,
        size_bytes=32,
        created_at=datetime(2025, 12, 31, tzinfo=UTC),
    )

    class Result:
        def scalars(self) -> list[object]:
            return [version, prior_version]

    class Session:
        async def scalar(self, _statement: ClauseElement) -> object:
            return dataset

        async def execute(self, _statement: ClauseElement) -> Result:
            return Result()

    response = await list_dataset_versions(
        workspace_id,
        dataset_id,
        _request(),
        _context(workspace_id),
        cast(AsyncSession, Session()),
    )

    response_data = cast(list[dict[str, object]], response["data"])
    assert response_data[0]["profile_summary"] == profile
    assert response_data[0]["version_number"] == 2
    assert response_data[0]["schema_definition"] == {"type": "object"}
    assert response_data[1]["version_number"] == 1
    assert response_data[1]["schema_definition"] == {
        "type": "object",
        "properties": {"email": {"type": "string"}},
    }
