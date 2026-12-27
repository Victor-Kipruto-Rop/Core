from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest
from fastapi import Request
from platform_api.api.v1.endpoints.pipeline_schedules import (
    ScheduleCreate,
    ScheduleUpdate,
    create_schedule,
    list_schedule_occurrences,
    list_schedules,
    update_schedule,
)
from platform_api.api.v1.endpoints.pipeline_triggers import (
    SubscriptionCreate,
    create_subscription,
    list_subscriptions,
)
from platform_api.api.v1.endpoints.workspaces import (
    get_workspace_summary,
    list_workspaces,
)
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.auth import Role
from platform_api.models.core import Workspace, WorkspaceMembership
from platform_api.models.storage import StorageObject
from sqlalchemy.ext.asyncio import AsyncSession


def request() -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "state": {"correlation_id": "surface-request"},
        }
    )


def context() -> WorkspaceContext:
    workspace_id = uuid4()
    return WorkspaceContext(
        principal=Principal("test", "user", "subject", "issuer", None, None),
        workspace=cast(Workspace, SimpleNamespace(id=workspace_id, status="active")),
        membership=cast(WorkspaceMembership, SimpleNamespace(user_id=uuid4())),
        role=cast(Role, SimpleNamespace(id=uuid4(), key="owner")),
        permissions=frozenset(
            {
                "pipelines.read",
                "pipelines.update",
                "pipelines.execute",
                "data_sources.read",
                "datasets.read",
                "workspace.read",
            }
        ),
        correlation_id="surface-request",
    )


@pytest.mark.asyncio
async def test_create_and_list_pipeline_schedules() -> None:
    ctx = context()
    pipeline_id = uuid4()
    pipeline = SimpleNamespace(
        id=pipeline_id,
        workspace_id=ctx.workspace.id,
        status="draft",
        deleted_at=None,
        published_version_id=None,
    )

    def add(row: object) -> None:
        if hasattr(row, "id") and getattr(row, "id", None) is None:
            row.id = uuid4()
        if hasattr(row, "created_at") and getattr(row, "created_at", None) is None:
            row.created_at = datetime.now(UTC)
        if hasattr(row, "updated_at") and getattr(row, "updated_at", None) is None:
            row.updated_at = datetime.now(UTC)
        if hasattr(row, "created_at"):
            row.created_at = datetime.now(UTC)
        if hasattr(row, "updated_at"):
            row.updated_at = datetime.now(UTC)

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=pipeline),
        add=Mock(side_effect=add),
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
        scalars=AsyncMock(),
    )
    payload = ScheduleCreate(
        cron_expression="*/5 * * * *",
        timezone="UTC",
        enabled=False,
    )
    created = await create_schedule(
        ctx.workspace.id,
        pipeline_id,
        payload,
        request(),
        ctx,
        cast(AsyncSession, session),
    )
    assert created["data"]["enabled"] is False

    schedule = SimpleNamespace(
        id=uuid4(),
        pipeline_id=pipeline_id,
        schedule_type="cron",
        cron_expression="*/5 * * * *",
        timezone="UTC",
        enabled=False,
        start_at=None,
        end_at=None,
        next_run_at=None,
        last_run_at=None,
        misfire_policy="skip",
        overlap_policy="skip",
        max_catch_up=3,
        skipped_occurrences=0,
        execution_parameters={},
    )
    result = MagicMock()
    result.all.return_value = [schedule]
    session.scalar = AsyncMock(return_value=pipeline)
    session.scalars = AsyncMock(return_value=result)
    listed = await list_schedules(
        ctx.workspace.id,
        pipeline_id,
        request(),
        ctx,
        cast(AsyncSession, session),
    )
    assert listed["data"][0]["cron_expression"] == "*/5 * * * *"


@pytest.mark.asyncio
async def test_update_schedule_enables_published_pipeline() -> None:
    from platform_api.api.v1.endpoints.pipeline_schedules import update_schedule

    ctx = context()
    pipeline_id = uuid4()
    schedule_id = uuid4()
    pipeline = SimpleNamespace(
        id=pipeline_id,
        workspace_id=ctx.workspace.id,
        status="published",
        published_version_id=uuid4(),
        deleted_at=None,
    )
    schedule_row = SimpleNamespace(
        id=schedule_id,
        pipeline_id=pipeline_id,
        schedule_type="cron",
        cron_expression="*/5 * * * *",
        timezone="UTC",
        enabled=False,
        start_at=None,
        end_at=None,
        next_run_at=None,
        last_run_at=None,
        misfire_policy="skip",
        overlap_policy="skip",
        max_catch_up=3,
        skipped_occurrences=0,
        execution_parameters={},
    )
    version = SimpleNamespace(
        id=pipeline.published_version_id,
        published_at=datetime.now(UTC),
        definition={
            "nodes": [{"id": "start", "type": "control.start", "config": {}}],
            "edges": [],
        },
    )
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, schedule_row, version]),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    response = await update_schedule(
        ctx.workspace.id,
        pipeline_id,
        schedule_id,
        ScheduleUpdate(enabled=True),
        request(),
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["enabled"] is True


@pytest.mark.asyncio
async def test_update_schedule_disables_pending_occurrences() -> None:
    ctx = context()
    pipeline_id = uuid4()
    schedule_id = uuid4()
    pipeline = SimpleNamespace(
        id=pipeline_id,
        workspace_id=ctx.workspace.id,
        status="draft",
        deleted_at=None,
        published_version_id=None,
    )
    schedule = SimpleNamespace(
        id=schedule_id,
        pipeline_id=pipeline_id,
        schedule_type="cron",
        cron_expression="*/5 * * * *",
        timezone="UTC",
        enabled=True,
        start_at=None,
        end_at=None,
        next_run_at=datetime.now(UTC),
        last_run_at=None,
        misfire_policy="skip",
        overlap_policy="skip",
        max_catch_up=3,
        skipped_occurrences=0,
        execution_parameters={},
    )
    occurrence = SimpleNamespace(status="queued", detail=None)
    pending = MagicMock()
    pending.all.return_value = [occurrence]
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, schedule]),
        scalars=AsyncMock(return_value=pending),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )

    updated = await update_schedule(
        ctx.workspace.id,
        pipeline_id,
        schedule_id,
        ScheduleUpdate(enabled=False),
        request(),
        ctx,
        cast(AsyncSession, session),
    )

    assert updated["data"]["enabled"] is False
    assert occurrence.status == "skipped"
    assert "disabled" in occurrence.detail


@pytest.mark.asyncio
async def test_list_schedule_occurrences_serializes_rows() -> None:
    ctx = context()
    now = datetime(2026, 1, 1, tzinfo=UTC)
    schedule = SimpleNamespace(id=uuid4())
    occurrence = SimpleNamespace(
        id=uuid4(),
        scheduled_for=now,
        status="succeeded",
        pipeline_run_id=uuid4(),
        detail="completed",
    )
    result = MagicMock()
    result.all.return_value = [occurrence]
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=schedule),
        scalars=AsyncMock(return_value=result),
    )

    response = await list_schedule_occurrences(
        ctx.workspace.id,
        uuid4(),
        schedule.id,
        request(),
        ctx,
        1,
        25,
        cast(AsyncSession, session),
    )
    assert response["data"][0]["status"] == "succeeded"


@pytest.mark.asyncio
async def test_create_and_list_event_subscriptions() -> None:
    ctx = context()
    pipeline_id = uuid4()
    pipeline = SimpleNamespace(
        id=pipeline_id,
        workspace_id=ctx.workspace.id,
        deleted_at=None,
    )
    now = datetime(2026, 1, 1, tzinfo=UTC)
    subscription = SimpleNamespace(
        id=uuid4(),
        pipeline_id=pipeline_id,
        event_type="order.completed",
        source_id=None,
        enabled=True,
        filter_={"status": "paid"},
        created_at=now,
        updated_at=now,
    )

    def add(row: object) -> None:
        if hasattr(row, "id") and getattr(row, "id", None) is None:
            row.id = uuid4()
        if hasattr(row, "created_at") and getattr(row, "created_at", None) is None:
            row.created_at = datetime.now(UTC)
        if hasattr(row, "updated_at") and getattr(row, "updated_at", None) is None:
            row.updated_at = datetime.now(UTC)

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[pipeline, None]),
        add=Mock(side_effect=add),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    created = await create_subscription(
        ctx.workspace.id,
        pipeline_id,
        SubscriptionCreate(
            event_type="order.completed",
            enabled=True,
            event_filter={"status": "paid"},
        ),
        request(),
        ctx,
        cast(AsyncSession, session),
    )
    assert created["data"]["event_type"] == "order.completed"

    result = MagicMock()
    result.all.return_value = [subscription]
    session.scalar = AsyncMock(return_value=pipeline)
    session.scalars = AsyncMock(return_value=result)
    listed = await list_subscriptions(
        ctx.workspace.id,
        pipeline_id,
        request(),
        ctx,
        cast(AsyncSession, session),
    )
    assert listed["data"][0]["filter"] == {"status": "paid"}


@pytest.mark.asyncio
async def test_list_workspaces_supports_api_key_and_user_paths() -> None:
    workspace = Workspace(
        id=uuid4(),
        name="Analytics",
        slug="analytics",
        status="active",
        workspace_type="individual",
        settings={},
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    principal = Principal(
        "key",
        "api_key",
        "prefix",
        None,
        None,
        None,
        workspace_id=str(workspace.id),
        permission_keys=frozenset({"workspace.read"}),
    )
    repository_result = SimpleNamespace(
        get=AsyncMock(return_value=workspace),
    )
    session = SimpleNamespace(scalar=AsyncMock())

    import platform_api.api.v1.endpoints.workspaces as endpoints

    original = endpoints.WorkspaceRepository
    endpoints.WorkspaceRepository = lambda _session: repository_result
    try:
        response = await list_workspaces(
            request(),
            principal,
            1,
            20,
            None,
            cast(AsyncSession, session),
        )
        assert response["pagination"]["total_items"] == 1
    finally:
        endpoints.WorkspaceRepository = original


@pytest.mark.asyncio
async def test_get_workspace_summary_counts_resources() -> None:
    ctx = context()
    count_result = MagicMock()
    count_result.scalar_one.side_effect = [2, 1, 3, 4, 1]
    session = SimpleNamespace(
        execute=AsyncMock(return_value=count_result),
    )
    summary = await get_workspace_summary(
        ctx.workspace.id,
        ctx,
        cast(AsyncSession, session),
    )
    assert summary["data"]["data_sources"] == 2


@pytest.mark.asyncio
async def test_storage_listing_overview_and_legal_holds() -> None:
    from platform_api.api.v1.endpoints.storage import (
        _document,
        list_storage_connections,
        list_storage_legal_holds,
        list_storage_objects,
        storage_overview,
    )

    ctx = context()
    now = datetime(2026, 1, 1, tzinfo=UTC)
    connection = SimpleNamespace(
        id=uuid4(),
        workspace_id=ctx.workspace.id,
        provider="minio",
        name="Primary",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="data",
        base_prefix="core",
        status="active",
        default_for_workspace=True,
        credential_id=uuid4(),
        last_tested_at=now,
        last_error=None,
        health_status="healthy",
        read_enabled=True,
        write_enabled=True,
        is_default=True,
        configuration_version=1,
        created_at=now,
        updated_at=now,
    )
    connection_result = MagicMock()
    connection_result.scalars.return_value = [connection]
    connection_session = SimpleNamespace(
        execute=AsyncMock(return_value=connection_result),
    )
    connections = await list_storage_connections(
        ctx,
        cast(AsyncSession, connection_session),
    )
    assert connections["data"][0]["name"] == "Primary"
    assert _document(connection)["provider"] == "minio"

    overview_session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[1024, 128, 3, 2]),
    )
    overview = await storage_overview(
        ctx,
        cast(AsyncSession, overview_session),
    )
    assert overview["data"]["used_bytes"] == 1024
    assert overview["data"]["object_count"] == 3

    object_row = SimpleNamespace(
        id=uuid4(),
        connection_id=uuid4(),
        object_key=f"workspaces/{ctx.workspace.id}/documents/file.txt",
        storage_layer="documents",
        content_type="text/plain",
        byte_size=12,
        checksum_sha256="a" * 64,
        status="committed",
        created_at=now,
    )
    object_result = MagicMock()
    object_result.scalars.return_value = [object_row]
    object_session = SimpleNamespace(
        execute=AsyncMock(return_value=object_result),
        scalar=AsyncMock(return_value=1),
    )
    objects = await list_storage_objects(
        ctx,
        1,
        25,
        cast(AsyncSession, object_session),
    )
    assert objects["data"][0]["byte_size"] == 12

    hold = SimpleNamespace(
        id=uuid4(),
        object_id=object_row.id,
        status="active",
        reason="retain",
        created_at=now,
        release_reason=None,
        released_at=None,
    )
    hold_result = MagicMock()
    hold_result.all.return_value = [hold]
    hold_session = SimpleNamespace(
        scalar=AsyncMock(return_value=object_row),
        scalars=AsyncMock(return_value=hold_result),
    )
    holds = await list_storage_legal_holds(
        object_row.id,
        ctx,
        cast(AsyncSession, hold_session),
    )
    assert holds["data"][0]["reason"] == "retain"


@pytest.mark.asyncio
async def test_validate_published_schedule_pipeline_contract() -> None:
    from platform_api.api.v1.endpoints.pipeline_schedules import (
        _validate_published_pipeline,
    )
    from platform_api.core.exceptions import ConflictError

    pipeline = SimpleNamespace(
        id=uuid4(),
        workspace_id=uuid4(),
        status="draft",
        published_version_id=None,
    )
    session = SimpleNamespace(scalar=AsyncMock(return_value=None))
    with pytest.raises(ConflictError):
        await _validate_published_pipeline(
            cast(AsyncSession, session),
            pipeline,
        )


@pytest.mark.asyncio
async def test_schedule_backfill_replays_existing_idempotent_runs() -> None:
    import hashlib
    import json

    from platform_api.api.v1.endpoints.pipeline_schedules import (
        ScheduleBackfill,
        create_schedule_backfill,
    )

    ctx = context()
    now = datetime(2026, 1, 1, tzinfo=UTC)
    schedule_id = uuid4()
    pipeline_id = uuid4()
    schedule_row = SimpleNamespace(
        id=schedule_id,
        workspace_id=ctx.workspace.id,
        pipeline_id=pipeline_id,
        enabled=True,
        cron_expression="*/5 * * * *",
        timezone="UTC",
    )
    pipeline = SimpleNamespace(
        id=pipeline_id,
        workspace_id=ctx.workspace.id,
        status="published",
        published_version_id=uuid4(),
        deleted_at=None,
    )
    version = SimpleNamespace(id=pipeline.published_version_id)
    start_at = datetime(2026, 1, 1, 0, 0, tzinfo=UTC)
    end_at = datetime(2026, 1, 1, 0, 10, tzinfo=UTC)
    execution_parameters = {"limit": 10}
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "start_at": start_at.isoformat(),
                "end_at": end_at.isoformat(),
                "execution_parameters": execution_parameters,
            },
            sort_keys=True,
            separators=(",", ":"),
            default=str,
        ).encode()
    ).hexdigest()
    existing_run = SimpleNamespace(
        id=uuid4(),
        status="succeeded",
        error_code=None,
        completed_at=now,
        metadata_={"request_fingerprint": fingerprint},
    )
    existing_result = MagicMock()
    existing_result.all.return_value = [existing_run]
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[schedule_row, pipeline, version]),
        scalars=AsyncMock(return_value=existing_result),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    response = await create_schedule_backfill(
        ctx.workspace.id,
        pipeline_id,
        schedule_id,
        ScheduleBackfill(
            start_at=start_at,
            end_at=end_at,
            execution_parameters=execution_parameters,
        ),
        request(),
        "backfill-key",
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["requested"] == 1
    assert response["data"]["dispatched"] == 0


@pytest.mark.asyncio
async def test_multipart_upload_initialization(monkeypatch: pytest.MonkeyPatch) -> None:
    import platform_api.api.v1.endpoints.storage as storage_endpoint

    ctx = context()
    payload = storage_endpoint.MultipartUploadCreate(
        connection_id=uuid4(),
        layer="documents",
        filename="orders.csv",
        content_type="text/csv",
        expected_size_bytes=1024,
    )
    connection = SimpleNamespace(
        id=payload.connection_id,
        write_enabled=True,
        credential_id=uuid4(),
        provider="minio",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="test-bucket",
    )
    session = SimpleNamespace(
        add=Mock(),
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "_connection",
        AsyncMock(return_value=connection),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "resolve_credential",
        AsyncMock(return_value={}),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "resolve_storage_credentials",
        lambda **_kwargs: SimpleNamespace(),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "create_multipart_upload",
        AsyncMock(return_value="upload-123"),
    )
    response = await storage_endpoint.initialize_multipart_upload(
        payload,
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["upload_id"] == "upload-123"


@pytest.mark.asyncio
async def test_direct_storage_upload_validation_failures() -> None:
    import platform_api.api.v1.endpoints.storage as storage_endpoint
    from fastapi import HTTPException

    ctx = context()
    invalid_base64 = storage_endpoint.StorageObjectUpload(
        connection_id=uuid4(),
        layer="documents",
        filename="file.txt",
        content_base64="%%%not-base64%%%",
        idempotency_key="invalid-base64",
    )
    with pytest.raises(HTTPException) as error:
        await storage_endpoint.create_storage_upload(
            invalid_base64,
            ctx,
            cast(AsyncSession, SimpleNamespace()),
        )
    assert error.value.status_code == 422

    unsupported_layer = storage_endpoint.StorageObjectUpload(
        connection_id=uuid4(),
        layer="temporary",
        filename="file.txt",
        content_base64="eA==",
        idempotency_key="unsupported-layer",
    )
    with pytest.raises(HTTPException) as error:
        await storage_endpoint.create_storage_upload(
            unsupported_layer,
            ctx,
            cast(AsyncSession, SimpleNamespace()),
        )
    assert error.value.status_code == 422

    oversized = storage_endpoint.StorageObjectUpload(
        connection_id=uuid4(),
        layer="documents",
        filename="file.bin",
        content_base64="A" * 7_000_000,
        idempotency_key="oversized",
    )
    with pytest.raises(HTTPException) as error:
        await storage_endpoint.create_storage_upload(
            oversized,
            ctx,
            cast(AsyncSession, SimpleNamespace()),
        )
    assert error.value.status_code in {413, 422}


@pytest.mark.asyncio
async def test_direct_storage_upload_success_path(monkeypatch: pytest.MonkeyPatch) -> None:
    import platform_api.api.v1.endpoints.storage as storage_endpoint

    ctx = context()
    payload = storage_endpoint.StorageObjectUpload(
        connection_id=uuid4(),
        layer="documents",
        filename="orders.csv",
        content_type="text/csv",
        content_base64="b3JkZXIsMQ==",
        idempotency_key="upload-key",
        external_llm_allowed=True,
    )
    connection = SimpleNamespace(
        id=payload.connection_id,
        write_enabled=True,
        status="configured",
        credential_id=uuid4(),
        provider="minio",
        endpoint="http://minio:9000",
        region="us-east-1",
        bucket="test-bucket",
    )

    def add(row: object) -> None:
        if hasattr(row, "id") and getattr(row, "id", None) is None:
            row.id = uuid4()

    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[None, 0, 0]),
        add=Mock(side_effect=add),
        flush=AsyncMock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "_connection",
        AsyncMock(return_value=connection),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "resolve_credential",
        AsyncMock(return_value={"access_key_id": "access", "secret_access_key": "secret"}),
    )
    monkeypatch.setattr(
        storage_endpoint,
        "resolve_storage_credentials",
        lambda **_kwargs: SimpleNamespace(),
    )

    async def put(_settings: object, key: str, content: bytes, content_type: str) -> object:
        return SimpleNamespace(
            object_key=key,
            content_type=content_type,
            byte_size=len(content),
            checksum_sha256="a" * 64,
        )

    monkeypatch.setattr(storage_endpoint, "put_storage_object", put)
    response = await storage_endpoint.create_storage_upload(
        payload,
        ctx,
        cast(AsyncSession, session),
    )
    assert response["data"]["byte_size"] == len(b"order,1")
    stored_object = next(
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], StorageObject)
    )
    assert stored_object.metadata_ == {
        "external_embedding_allowed": False,
        "external_llm_allowed": True,
    }
