import hashlib
import hmac
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request, Response
from platform_api.api.v1.endpoints.security import (
    ApiKeyCreate,
    ServiceAccountCreate,
    create_api_key,
    create_service_account,
    list_credential_metadata,
)
from platform_api.core.auth import Principal, validate_api_key
from platform_api.core.workspace_context import (
    WorkspaceContext,
    require_workspace_permission,
)
from platform_api.models.audit import AuditLog
from platform_api.models.auth import (
    ApiKey,
    ApiKeyPermission,
    ServiceAccount,
    ServiceAccountPermission,
)
from platform_shared.config import get_settings


def make_request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {},
        }
    )


def make_context(permission_keys: frozenset[str]) -> WorkspaceContext:
    return WorkspaceContext(
        principal=Principal("user-id", "user", "subject", "issuer", None, None),
        workspace=SimpleNamespace(id=uuid4(), status="active"),
        membership=SimpleNamespace(user_id=uuid4()),
        role=SimpleNamespace(id=uuid4(), key="administrator"),
        permissions=permission_keys,
        correlation_id="request-id",
    )


async def test_api_key_authentication_loads_only_granted_permissions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    pepper = "test-api-key-pepper"
    monkeypatch.setenv("API_KEY_DIGEST_SECRET", pepper)
    get_settings.cache_clear()
    raw_key = "dp_live_test-secret"
    digest = hmac.new(pepper.encode(), raw_key.encode(), hashlib.sha256).hexdigest()
    row = SimpleNamespace(
        id=uuid4(),
        workspace_id=uuid4(),
        service_account_id=None,
        expires_at=None,
        last_used_at=None,
    )
    permission_result = MagicMock()
    permission_result.scalars.return_value = ["datasets.read"]
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=row),
        execute=AsyncMock(return_value=permission_result),
        commit=AsyncMock(),
    )

    request = make_request()
    principal = await validate_api_key(request, raw_key, session)

    assert principal.workspace_id == str(row.workspace_id)
    assert principal.permission_keys == frozenset({"datasets.read"})
    assert request.state.api_key_digest == digest
    assert row.last_used_at is not None
    session.execute.assert_awaited_once()
    session.commit.assert_awaited_once()
    get_settings.cache_clear()


async def test_credential_metadata_list_excludes_secret_references() -> None:
    context = make_context(frozenset({"credentials.read_metadata"}))
    row = SimpleNamespace(
        id=uuid4(),
        name="Scoped storage key",
        credential_type="s3",
        status="active",
        secret_reference="encrypted://should-not-be-returned",
    )
    result = MagicMock()
    result.scalars.return_value = [row]
    session = SimpleNamespace(execute=AsyncMock(return_value=result))

    response = await list_credential_metadata(context, session)

    assert response["data"] == [
        {
            "id": str(row.id),
            "name": row.name,
            "credential_type": "s3",
            "status": "active",
        }
    ]


async def test_api_key_permission_dependency_denies_ungranted_action() -> None:
    context = WorkspaceContext(
        principal=Principal(
            "key-id",
            "api_key",
            "prefix",
            None,
            None,
            None,
            workspace_id=str(uuid4()),
            permission_keys=frozenset({"datasets.read"}),
        ),
        workspace=SimpleNamespace(id=uuid4(), status="active"),
        membership=None,
        role=None,
        permissions=frozenset({"datasets.read"}),
        correlation_id="request-id",
    )

    assert await require_workspace_permission("datasets.read")(context) is context
    with pytest.raises(HTTPException) as error:
        await require_workspace_permission("datasets.delete")(context)
    assert error.value.status_code == 403


async def test_api_key_creation_persists_only_requested_scopes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.security.generate_api_key",
        lambda _environment: ("dp_live_one-time-secret", "digest", "dp_live_one"),
    )
    context = make_context(frozenset({"api_keys.create", "datasets.read", "pipelines.read"}))
    permission = SimpleNamespace(id=uuid4(), key="datasets.read")
    permission_result = MagicMock()
    permission_result.scalars.return_value = [permission]

    api_key_row: ApiKey | None = None

    async def flush() -> None:
        assert api_key_row is not None
        api_key_row.id = uuid4()

    async def refresh(row: ApiKey) -> None:
        row.id = uuid4()

    def add(row: object) -> None:
        nonlocal api_key_row
        if isinstance(row, ApiKey):
            api_key_row = row

    session = SimpleNamespace(
        add=Mock(side_effect=add),
        execute=AsyncMock(return_value=permission_result),
        flush=AsyncMock(side_effect=flush),
        commit=AsyncMock(),
        refresh=AsyncMock(side_effect=refresh),
    )
    headers = Response()
    response = await create_api_key(
        ApiKeyCreate(name="read-only automation", permission_keys=["datasets.read"]),
        context,
        session,
        response=headers,
    )

    added = [call.args[0] for call in session.add.call_args_list]
    key = next(row for row in added if isinstance(row, ApiKey))
    grants = [row for row in added if isinstance(row, ApiKeyPermission)]
    assert response["data"]["key"] == "dp_live_one-time-secret"
    assert headers.headers["Cache-Control"] == "no-store"
    assert key.workspace_id == context.workspace.id
    assert key.created_by == context.membership.user_id
    assert [grant.permission_id for grant in grants] == [permission.id]
    session.commit.assert_awaited_once()


async def test_api_key_creation_rejects_privilege_escalation() -> None:
    context = make_context(frozenset({"api_keys.create"}))
    session = SimpleNamespace(add=Mock(), commit=AsyncMock(), refresh=AsyncMock())

    with pytest.raises(HTTPException) as error:
        await create_api_key(
            ApiKeyCreate(name="escalated", permission_keys=["datasets.read"]),
            context,
            session,
            response=Response(),
        )

    assert error.value.status_code == 403
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_service_account_creation_persists_delegated_scopes() -> None:
    context = make_context(frozenset({"service_accounts.create", "datasets.read"}))
    permission = SimpleNamespace(id=uuid4(), key="datasets.read")
    permission_result = MagicMock()
    permission_result.scalars.return_value = [permission]
    account_row = None

    async def flush() -> None:
        assert account_row is not None
        account_row.id = uuid4()

    def add(row: object) -> None:
        nonlocal account_row
        if isinstance(row, ServiceAccount):
            account_row = row

    session = SimpleNamespace(
        add=Mock(side_effect=add),
        execute=AsyncMock(return_value=permission_result),
        flush=AsyncMock(side_effect=flush),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    response = await create_service_account(
        ServiceAccountCreate(name="warehouse loader", permission_keys=["datasets.read"]),
        context,
        session,
    )

    grants = [
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], ServiceAccountPermission)
    ]
    assert response["data"]["permission_keys"] == ["datasets.read"]
    assert grants[0].service_account_id == account_row.id
    assert grants[0].permission_id == permission.id
    assert account_row.created_by == context.membership.user_id
    audit = next(
        row.args[0] for row in session.add.call_args_list if isinstance(row.args[0], AuditLog)
    )
    assert audit.action == "service_account.created"
    assert audit.metadata_ == {}


async def test_service_account_api_key_cannot_exceed_identity_scopes() -> None:
    context = make_context(frozenset({"api_keys.create", "datasets.read", "pipelines.read"}))
    service_account = SimpleNamespace(
        id=uuid4(),
        workspace_id=context.workspace.id,
        status="active",
        disabled_at=None,
    )
    service_permission_result = MagicMock()
    service_permission_result.scalars.return_value = ["datasets.read"]
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=service_account),
        execute=AsyncMock(return_value=service_permission_result),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    with pytest.raises(HTTPException) as error:
        await create_api_key(
            ApiKeyCreate(
                name="over-scoped",
                permission_keys=["pipelines.read"],
                service_account_id=service_account.id,
            ),
            context,
            session,
            response=Response(),
        )

    assert error.value.status_code == 403
    session.add.assert_not_called()
    session.commit.assert_not_awaited()


async def test_api_key_scopes_are_intersected_with_active_service_account(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    pepper = "test-api-key-pepper"
    monkeypatch.setenv("API_KEY_DIGEST_SECRET", pepper)
    get_settings.cache_clear()
    raw_key = "dp_live_service-account-key"
    workspace_id = uuid4()
    row = SimpleNamespace(
        id=uuid4(),
        workspace_id=workspace_id,
        service_account_id=uuid4(),
        expires_at=None,
        last_used_at=None,
    )
    service_account = SimpleNamespace(
        id=row.service_account_id,
        workspace_id=workspace_id,
        status="active",
        disabled_at=None,
        name="warehouse loader",
    )
    api_permissions = MagicMock()
    api_permissions.scalars.return_value = ["datasets.read", "pipelines.read"]
    service_permissions = MagicMock()
    service_permissions.scalars.return_value = ["datasets.read"]
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[row, service_account]),
        execute=AsyncMock(side_effect=[api_permissions, service_permissions]),
        commit=AsyncMock(),
    )

    principal = await validate_api_key(make_request(), raw_key, session)

    assert principal.name == "warehouse loader"
    assert principal.permission_keys == frozenset({"datasets.read"})
    get_settings.cache_clear()
