from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints.catalog import (
    FieldClassificationUpdate,
    GlossaryTermCreate,
    create_glossary_term,
    list_field_classifications,
    list_glossary_terms,
    update_field_classification,
)
from platform_api.core.auth import Principal
from platform_api.core.exceptions import ResourceNotFound
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.audit import AuditLog
from platform_api.models.catalog import DatasetFieldClassification, GlossaryTerm
from platform_api.models.core import Workspace, WorkspaceMembership
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ClauseElement


def _request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "PUT",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "catalog-governance-test"},
        }
    )


def _context(workspace_id: object) -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("actor", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=None,
        permissions=frozenset({"datasets.read", "datasets.update"}),
        correlation_id="catalog-governance-test",
    )


@pytest.mark.asyncio
async def test_field_classification_suggestions_require_review_and_allow_override() -> None:
    workspace_id = uuid4()
    dataset_id = uuid4()
    dataset = SimpleNamespace(
        id=dataset_id,
        workspace_id=workspace_id,
        schema_definition={
            "properties": {
                "email_address": {"type": "string"},
                "order_total": {"type": "number"},
            }
        },
    )
    statement_text: list[str] = []

    class Rows:
        def scalars(self) -> list[object]:
            return []

    class Session:
        def __init__(self) -> None:
            self.rows: list[object] = []

        async def scalar(self, statement: ClauseElement) -> object:
            statement_text.append(str(statement))
            return None if "dataset_field_classifications" in str(statement) else dataset

        async def execute(self, _statement: ClauseElement) -> Rows:
            return Rows()

        def add(self, row: object) -> None:
            self.rows.append(row)

        async def flush(self) -> None:
            for row in self.rows:
                if isinstance(row, DatasetFieldClassification):
                    row.id = uuid4()

        async def commit(self) -> None:
            return None

    session = Session()
    initial = await list_field_classifications(
        workspace_id,
        dataset_id,
        _request(),
        _context(workspace_id),
        cast(AsyncSession, session),
    )
    fields = cast(list[dict[str, object]], initial["data"])
    email = next(item for item in fields if item["field_name"] == "email_address")
    total = next(item for item in fields if item["field_name"] == "order_total")
    assert email["suggested_classification"] == "restricted"
    assert email["reviewed"] is False
    assert total["suggested_classification"] is None

    response = await update_field_classification(
        workspace_id,
        dataset_id,
        FieldClassificationUpdate(
            field_name="email_address",
            classification="confidential",
        ),
        _request(),
        _context(workspace_id),
        cast(AsyncSession, session),
    )

    field_data = cast(dict[str, object], response["data"])
    assert field_data["classification"] == "confidential"
    assert field_data["reviewed"] is True
    assert all("workspace_id" in statement for statement in statement_text)
    audit = next(row for row in session.rows if isinstance(row, AuditLog))
    assert audit.action == "dataset.field_classification_reviewed"
    assert audit.metadata_["fields"] == ["classification", "field_name"]
    assert "confidential" not in str(audit.metadata_)


@pytest.mark.asyncio
async def test_glossary_term_creation_links_only_to_workspace_fields_and_audits_names() -> None:
    workspace_id = uuid4()
    dataset_id = uuid4()
    dataset = SimpleNamespace(
        id=dataset_id,
        workspace_id=workspace_id,
        schema_definition={"properties": {"customer_email": {"type": "string"}}},
    )

    class Session:
        def __init__(self) -> None:
            self.rows: list[object] = []

        async def scalar(self, _statement: ClauseElement) -> object:
            return dataset

        def add(self, row: object) -> None:
            self.rows.append(row)

        async def flush(self) -> None:
            for row in self.rows:
                if isinstance(row, GlossaryTerm):
                    row.id = uuid4()
                    row.created_at = datetime.now(UTC)
                    row.updated_at = row.created_at

        async def commit(self) -> None:
            return None

    session = Session()
    response = await create_glossary_term(
        workspace_id,
        GlossaryTermCreate(
            term="Customer email",
            definition="The address used to contact a customer.",
            dataset_id=dataset_id,
            field_name="customer_email",
        ),
        _request(),
        _context(workspace_id),
        cast(AsyncSession, session),
    )

    row = next(item for item in session.rows if isinstance(item, GlossaryTerm))
    audit = next(item for item in session.rows if isinstance(item, AuditLog))
    data = cast(dict[str, object], response["data"])
    assert data["term"] == "Customer email"
    assert row.term_key == "customer email"
    assert data["field_name"] == "customer_email"
    assert audit.metadata_["fields"] == [
        "dataset_id",
        "definition",
        "field_name",
        "term",
    ]
    assert "address used to contact" not in str(audit.metadata_)


@pytest.mark.asyncio
async def test_glossary_term_rejects_fields_not_in_workspace_dataset_schema() -> None:
    from fastapi import HTTPException

    workspace_id = uuid4()
    dataset_id = uuid4()
    dataset = SimpleNamespace(
        id=dataset_id,
        workspace_id=workspace_id,
        schema_definition={"properties": {"valid_field": {"type": "string"}}},
    )

    class Session:
        async def scalar(self, _statement: ClauseElement) -> object:
            return dataset

    with pytest.raises(HTTPException, match="Field is not present"):
        await create_glossary_term(
            workspace_id,
            GlossaryTermCreate(
                term="Invalid link",
                definition="A glossary term.",
                dataset_id=dataset_id,
                field_name="other_workspace_field",
            ),
            _request(),
            _context(workspace_id),
            cast(AsyncSession, Session()),
        )


@pytest.mark.asyncio
async def test_glossary_dataset_link_lookup_is_workspace_scoped() -> None:
    workspace_id = uuid4()
    statement_text: list[str] = []

    class Session:
        async def scalar(self, statement: ClauseElement) -> None:
            statement_text.append(str(statement.compile(dialect=postgresql.dialect())))
            return None

    with pytest.raises(ResourceNotFound):
        await create_glossary_term(
            workspace_id,
            GlossaryTermCreate(
                term="Unavailable dataset",
                definition="A glossary term with an unavailable dataset.",
                dataset_id=uuid4(),
            ),
            _request(),
            _context(workspace_id),
            cast(AsyncSession, Session()),
        )

    assert len(statement_text) == 1
    assert "datasets.workspace_id" in statement_text[0]
    assert "datasets.id" in statement_text[0]


@pytest.mark.asyncio
async def test_glossary_search_is_workspace_scoped_and_uses_generated_vector() -> None:
    workspace_id = uuid4()
    statements: list[str] = []

    class Result:
        def scalars(self) -> list[object]:
            return []

        def scalar_one(self) -> int:
            return 0

    class Session:
        async def execute(self, statement: ClauseElement) -> Result:
            statements.append(str(statement.compile(dialect=postgresql.dialect())))
            return Result()

    response = await list_glossary_terms(
        workspace_id,
        _request(),
        _context(workspace_id),
        1,
        25,
        "finance",
        None,
        cast(AsyncSession, Session()),
    )

    pagination = cast(dict[str, object], response["pagination"])
    assert pagination["total_items"] == 0
    assert len(statements) == 2
    assert all("glossary_terms.workspace_id" in statement for statement in statements)
    assert all("glossary_terms.search_vector" in statement for statement in statements)
