from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

import pytest
from platform_api.orchestration import executor, scheduler
from platform_api.orchestration.scheduling import (
    select_misfire_occurrences,
    validate_schedule,
)
from platform_api.schemas.resources import (
    PipelineCreate,
    PipelineUpdate,
    PipelineVersionCreate,
)
from platform_api.storage.keys import bronze_batch_key, managed_object_key, workspace_layer_prefix
from platform_api.storage.providers import (
    StorageConfigurationError,
    resolve_storage_credentials,
)
from pydantic import ValidationError


@pytest.mark.parametrize(
    ("operator", "left", "right", "expected"),
    [
        ("equals", "a", "a", True),
        ("not_equals", "a", "b", True),
        ("greater_than", 3, 2, True),
        ("greater_than_or_equal", 3, 3, True),
        ("less_than", 2, 3, True),
        ("less_than_or_equal", 3, 3, True),
        ("contains", "hello world", "world", True),
        ("is_present", "value", None, True),
        ("is_absent", None, None, True),
    ],
)
def test_executor_condition_contract(
    operator: str, left: object, right: object, expected: bool
) -> None:
    assert (
        executor._evaluate_condition({"operator": operator, "left": left, "right": right}, {})
        is expected
    )


@pytest.mark.parametrize("operator", ["unknown", "", "regex"])
def test_executor_rejects_unknown_condition(operator: str) -> None:
    with pytest.raises(RuntimeError, match="unsupported|invalid"):
        executor._evaluate_condition({"operator": operator, "left": 1, "right": 1}, {})


@pytest.mark.parametrize(
    "operand",
    [[], {}, object()],
)
def test_executor_rejects_invalid_condition_operand(operand: object) -> None:
    with pytest.raises(RuntimeError):
        executor._resolve_condition_operand(operand, {})


def test_condition_reference_resolves_upstream_output() -> None:
    assert (
        executor._resolve_condition_operand(
            {"from_task": "extract", "output": "record_count"},
            {"extract": {"record_count": 7}},
        )
        == 7
    )


@pytest.mark.parametrize(
    ("operator", "left", "right"),
    [
        ("greater_than", "a", 1),
        ("less_than", [], 1),
        ("contains", 1, "1"),
    ],
)
def test_condition_rejects_incompatible_operands(
    operator: str,
    left: object,
    right: object,
) -> None:
    with pytest.raises(RuntimeError):
        executor._evaluate_condition({"operator": operator, "left": left, "right": right}, {})


@pytest.mark.parametrize(
    ("task_type", "config", "inputs", "expected"),
    [
        ("control.join", {}, {}, False),
        ("control.end", {}, {"a": {"_core_skipped": True}}, True),
        ("control.start", {}, {"a": {"_core_skipped": True}}, True),
        ("source.extract", {}, {"a": {"_core_skipped": True}}, True),
        ("source.extract", {}, {}, False),
    ],
)
def test_task_skip_contract(
    task_type: str,
    config: dict[str, object],
    inputs: dict[str, object],
    expected: bool,
) -> None:
    assert executor._should_skip_task(task_type, config, inputs) is expected


@pytest.mark.parametrize(
    ("policy", "max_catch_up", "due_count"),
    [
        ("skip", 3, 0),
        ("latest", 3, 1),
        ("catch_up", 2, 2),
    ],
)
def test_scheduler_misfire_policy_expanded(policy: str, max_catch_up: int, due_count: int) -> None:
    due = [datetime(2026, 1, 1, hour=hour, tzinfo=UTC) for hour in range(4)]
    dispatched, skipped = select_misfire_occurrences(due, policy, max_catch_up)
    assert len(dispatched) == due_count
    assert len(skipped) == 4 - due_count


@pytest.mark.parametrize(
    "cron",
    ["* * * * *", "*/1 * * * *", "*/5 * * * *", "0 9 * * 1-5"],
)
def test_schedule_validation_accepts_or_rejects_interval(cron: str) -> None:
    if cron == "* * * * *" or cron == "*/1 * * * *":
        with pytest.raises(ValueError):
            validate_schedule(cron, "UTC")
    else:
        validate_schedule(cron, "UTC")


@pytest.mark.parametrize(
    ("workspace_id", "layer"),
    [(uuid4(), "bronze"), (uuid4(), "silver"), (uuid4(), "gold"), (uuid4(), "quarantine")],
)
def test_workspace_layer_prefix_and_managed_keys(workspace_id, layer: str) -> None:
    prefix = workspace_layer_prefix(workspace_id, layer)
    key = managed_object_key(workspace_id, layer, uuid4(), "report file.csv")
    assert key.startswith(prefix)
    assert ".." not in key.split("/")


def test_bronze_key_requires_lowercase_sha256() -> None:
    workspace_id = uuid4()
    source_id = uuid4()
    run_id = uuid4()
    with pytest.raises(ValueError):
        bronze_batch_key(workspace_id, source_id, run_id, "ABC")
    key = bronze_batch_key(workspace_id, source_id, run_id, "a" * 64)
    assert str(source_id) in key and str(run_id) in key


@pytest.mark.parametrize(
    ("provider", "endpoint", "region"),
    [
        ("aws_s3", None, "us-east-1"),
        ("minio", "http://127.0.0.1:9000", "us-east-1"),
        ("cloudflare_r2", "https://account.r2.cloudflarestorage.com", "auto"),
    ],
)
def test_storage_provider_settings_accept_supported_shapes(
    provider: str,
    endpoint: str | None,
    region: str | None,
) -> None:
    credential = (
        {"access_key_id": "test", "secret_access_key": "test"} if provider != "aws_s3" else {}
    )
    settings = resolve_storage_credentials(
        provider=provider,  # type: ignore[arg-type]
        endpoint=endpoint,
        region=region,
        bucket="test-bucket",
        credential=credential,
    )
    assert settings.bucket == "test-bucket"


@pytest.mark.parametrize(
    ("provider", "endpoint", "region", "credential"),
    [
        ("aws_s3", "https://example.test", "us-east-1", {}),
        ("aws_s3", None, None, {}),
        ("minio", "http://remote.example.test:9000", "us-east-1", {}),
        (
            "cloudflare_r2",
            "https://example.test",
            None,
            {"access_key_id": "a", "secret_access_key": "b"},
        ),
        ("aws_s3", None, "us-east-1", {"access_key_id": "a"}),
    ],
)
def test_storage_provider_settings_reject_invalid_shapes(
    provider: str,
    endpoint: str | None,
    region: str | None,
    credential: dict[str, object],
) -> None:
    with pytest.raises(StorageConfigurationError):
        resolve_storage_credentials(
            provider=provider,  # type: ignore[arg-type]
            endpoint=endpoint,
            region=region,
            bucket="test-bucket",
            credential=credential,
        )


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "Pipeline"},
        {"name": "Pipeline", "description": "Description"},
    ],
)
def test_pipeline_create_contract_accepts_valid_payload(payload: dict[str, object]) -> None:
    assert PipelineCreate(**payload).name == "Pipeline"


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"name": ""},
    ],
)
def test_pipeline_create_contract_rejects_invalid_payload(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        PipelineCreate(**payload)


def test_pipeline_update_contract_accepts_partial_updates() -> None:
    assert PipelineUpdate(description="Updated").description == "Updated"


@pytest.mark.parametrize(
    "definition",
    [
        {"nodes": [], "edges": []},
        {"nodes": [{"id": "start", "type": "control.start", "config": {}}], "edges": []},
    ],
)
def test_pipeline_version_contract_accepts_definition(definition: dict[str, object]) -> None:
    assert PipelineVersionCreate(definition=definition).definition == definition


def test_schedule_and_backfill_helpers_cover_empty_due_lists() -> None:
    schedule = SimpleNamespace(
        next_run_at=datetime(2026, 1, 1, tzinfo=UTC),
        end_at=None,
        cron_expression="*/5 * * * *",
        timezone="UTC",
        misfire_policy="skip",
        max_catch_up=3,
    )
    occurrences, overflow = scheduler._due_occurrences(
        schedule,
        datetime(2026, 1, 1, tzinfo=UTC),
    )
    assert len(occurrences) >= 1
    assert overflow is False


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("task_type", "config", "inputs", "expected"),
    [
        ("control.start", {}, {}, {"completed": True}),
        ("control.end", {}, {}, {"completed": True}),
        ("control.join", {}, {}, {"completed": True}),
        (
            "control.condition",
            {"operator": "is_present", "left": "value"},
            {},
            {"condition": True},
        ),
        (
            "control.fail",
            {"message": "fixture failure"},
            {},
            None,
        ),
    ],
)
async def test_executor_control_operations(
    task_type: str,
    config: dict[str, object],
    inputs: dict[str, object],
    expected: dict[str, object] | None,
) -> None:
    run = SimpleNamespace(id=uuid4(), workspace_id=uuid4(), metadata_={})
    session = SimpleNamespace()
    if task_type == "control.fail":
        with pytest.raises(RuntimeError, match="fixture failure"):
            await executor._execute_task_operation(
                session,
                run,
                task_type,
                "control",
                config,
                inputs,
            )
        return
    result = await executor._execute_task_operation(
        session,
        run,
        task_type,
        "control",
        config,
        inputs,
    )
    assert result == expected
