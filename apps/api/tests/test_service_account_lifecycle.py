from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from platform_api.api.v1.endpoints.security import disable_service_account


def _context() -> SimpleNamespace:
    return SimpleNamespace(
        principal=SimpleNamespace(principal_type="user"),
        workspace=SimpleNamespace(id=uuid4()),
        membership=SimpleNamespace(user_id=uuid4()),
        correlation_id="service-fixture",
    )


async def test_service_account_disable_records_only_one_safe_audit() -> None:
    context = _context()
    row = SimpleNamespace(id=uuid4(), status="active", disabled_at=None)
    db = SimpleNamespace(scalar=AsyncMock(return_value=row), add=Mock(), commit=AsyncMock())
    await disable_service_account(row.id, context, db)
    await disable_service_account(row.id, context, db)
    assert row.status == "disabled"
    assert row.disabled_at is not None
    db.commit.assert_awaited_once()
    db.add.assert_called_once()
    audit = db.add.call_args.args[0]
    assert audit.action == "service_account.disabled"
    assert audit.resource_id == row.id
    assert audit.workspace_id == context.workspace.id
    assert audit.metadata_ == {}


async def test_unavailable_service_account_leaves_no_audit_or_commit() -> None:
    context = _context()
    db = SimpleNamespace(scalar=AsyncMock(return_value=None), add=Mock(), commit=AsyncMock())
    with pytest.raises(HTTPException) as err:
        await disable_service_account(uuid4(), context, db)
    assert err.value.status_code == 404
    db.add.assert_not_called()
    db.commit.assert_not_awaited()
