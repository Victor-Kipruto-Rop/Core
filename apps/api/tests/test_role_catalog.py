from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

from platform_api.api.v1.endpoints.security import list_roles
from sqlalchemy.dialects import postgresql


async def test_role_catalog_contains_only_system_roles_and_their_grants() -> None:
    role_id, empty_id = uuid4(), uuid4()
    roles = MagicMock()
    roles.scalars.return_value = [
        SimpleNamespace(
            id=role_id, key="owner", name="Owner", description=None, is_system_role=True
        ),
        SimpleNamespace(
            id=empty_id, key="empty", name="No grants", description=None, is_system_role=True
        ),
    ]
    grants = MagicMock()
    grants.all.return_value = [(role_id, "members.read"), (role_id, "workspace.read")]
    session = SimpleNamespace(execute=AsyncMock(side_effect=[roles, grants]))

    result = await list_roles(SimpleNamespace(correlation_id="fixture-request"), session)

    assert result["meta"] == {"request_id": "fixture-request"}
    assert [row["permission_keys"] for row in result["data"]] == [
        ["members.read", "workspace.read"],
        [],
    ]
    calls = session.execute.await_args_list
    role_query = str(calls[0].args[0].compile(dialect=postgresql.dialect()))
    assert "roles.workspace_id IS NULL" in role_query
    assert "roles.is_system_role IS true" in role_query
    grant_query = calls[1].args[0].compile(dialect=postgresql.dialect())
    assert list(grant_query.params.values()) == [[role_id, empty_id]]


async def test_empty_role_catalog_does_not_fetch_grants() -> None:
    roles = MagicMock()
    roles.scalars.return_value = []
    session = SimpleNamespace(execute=AsyncMock(return_value=roles))

    result = await list_roles(SimpleNamespace(correlation_id="fixture-request"), session)

    assert result["data"] == []
    session.execute.assert_awaited_once()
