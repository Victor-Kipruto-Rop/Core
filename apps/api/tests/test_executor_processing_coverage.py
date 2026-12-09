from types import SimpleNamespace
from typing import Any

import pytest
from platform_api.connectors.base import (
    ConnectorError,
    ExtractContext,
)
from platform_api.connectors.databases import MongoConnector, PostgreSqlConnector
from platform_api.orchestration.executor import (
    _manifest_ids,
    _safe_error,
    _should_skip_task,
    _task_error_code,
)
from platform_api.processing.contracts import (
    QualityRule,
    TransformationContract,
)
from platform_api.processing.runtime import _json_safe, _rule_failures, process_records


def test_executor_safe_error_and_skip_contracts() -> None:
    connector_error = ConnectorError("CREDENTIAL_UNAVAILABLE", "credential unavailable")
    assert _safe_error(connector_error) == "credential unavailable"
    assert (
        _safe_error(RuntimeError("secret"))
        == "Task execution failed. Review the sanitized task logs."
    )
    assert _task_error_code(connector_error) == "CREDENTIAL_UNAVAILABLE"
    assert _task_error_code(TimeoutError()) == "TASK_EXECUTION_TIMEOUT"
    assert _task_error_code(ValueError()) == "TASK_EXECUTION_FAILED"
    assert _manifest_ids(
        {"manifest_ids": ["12345678-1234-5678-1234-567812345678"]},
        {},
    ) == ["12345678-1234-5678-1234-567812345678"]
    assert _manifest_ids(
        {},
        {"extract": {"manifest_ids": ["12345678-1234-5678-1234-567812345678"]}},
    ) == ["12345678-1234-5678-1234-567812345678"]
    with pytest.raises(RuntimeError, match="invalid"):
        _manifest_ids({"manifest_ids": [object()]}, {})
    with pytest.raises(RuntimeError, match="No manifest"):
        _manifest_ids({}, {})
    assert _should_skip_task("control.end", {}, {"a": {"_core_skipped": True}})
    assert not _should_skip_task("control.end", {}, {})


def test_processing_transform_and_quality_branches() -> None:
    contract = TransformationContract(
        operations=[
            {"op": "rename", "from": "name", "to": "customer"},
            {"op": "cast", "column": "amount", "to": "integer"},
            {"op": "filter", "column": "amount", "operator": "greater_than", "value": 5},
            {"op": "fill", "column": "missing", "value": "filled"},
            {"op": "drop", "column": "name"},
        ]
    )
    rules = [
        QualityRule(column="customer", rule="required"),
        QualityRule(column="customer", rule="email"),
        QualityRule(column="amount", rule="min", value=1),
        QualityRule(column="amount", rule="max", value=100),
        QualityRule(column="customer", rule="regex", value=r"^[^@]+@"),
        QualityRule(column="customer", rule="in", value=["valid@example.test"]),
    ]
    result = process_records(
        [
            {"name": "valid@example.test", "amount": 10, "missing": None},
            {"name": "", "amount": None, "missing": None},
        ],
        contract=contract,
        rules=rules,
    )
    assert result.valid_record_count + result.quarantined_record_count == 1
    assert result.output_checksum
    assert _rule_failures({"customer": None}, rules[:1]) == ["customer:required"]
    assert _json_safe({"date": SimpleNamespace(isoformat=lambda: "2026-01-01")}) == {
        "date": "2026-01-01"
    }
    assert isinstance(_json_safe(object()), str)


@pytest.mark.asyncio
async def test_postgresql_connector_lifecycle_with_query_mock(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connector = PostgreSqlConnector(
        {
            "host": "127.0.0.1",
            "port": 5432,
            "database": "test",
            "username": "test",
            "table": "orders",
        },
        {"password": "test"},
    )

    async def query(
        _statement: str,
        *_args: object,
        **_kwargs: object,
    ) -> tuple[
        list[dict[str, object]],
        tuple[str, ...],
    ]:
        return [{"id": 1, "name": "alpha"}], ("id", "name")

    import platform_api.connectors.databases as databases

    async def allow_remote_host(_host: str) -> None:
        return None

    monkeypatch.setattr(databases, "validate_remote_host", allow_remote_host)

    class Connection:
        async def __aenter__(self) -> "Connection":
            return self

        async def __aexit__(self, *_args: object) -> None:
            return None

        async def execute(self, _statement: object) -> object:
            class Result:
                def keys(self) -> tuple[str, str]:
                    return ("id", "name")

                def mappings(self) -> object:
                    class Rows:
                        def all(self) -> list[dict[str, object]]:
                            return [{"id": 1, "name": "alpha"}]

                    return Rows()

            return Result()

    class Engine:
        def connect(self) -> Connection:
            return Connection()

        async def dispose(self) -> None:
            return None

    monkeypatch.setattr(databases, "create_async_engine", lambda *_args, **_kwargs: Engine())
    monkeypatch.setattr(connector, "_query", query)
    await connector.test_connection()
    streams = await connector.discover()
    assert streams[0].name == "orders"
    preview = await connector.preview("orders", 10)
    assert preview.records
    extracted = connector.extract(ExtractContext(stream="orders", limit=10, batch_size=10))
    batches = [batch async for batch in extracted]
    assert batches


@pytest.mark.asyncio
async def test_mongodb_connector_lifecycle_with_collection_mock(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connector = MongoConnector(
        {
            "host": "127.0.0.1",
            "database": "test",
            "collection": "orders",
        }
    )

    class Cursor:
        def sort(self, *_args: object) -> "Cursor":
            return self

        def limit(self, _count: int) -> "Cursor":
            return self

        async def to_list(self, length: int) -> list[dict[str, object]]:
            return [{"_id": "1", "name": "alpha"}]

    class Collection:
        def find(self, *_args: object) -> Cursor:
            return Cursor()

        async def find_one(self, *_args: object, **_kwargs: object) -> dict[str, object] | None:
            return {"_id": "1", "name": "alpha"}

    class Database:
        class Admin:
            async def command(self, *_args: object) -> dict[str, object]:
                return {"ok": 1}

        def __init__(self) -> None:
            self.admin = self.Admin()

        def __getitem__(self, _name: str) -> Collection:
            return Collection()

        async def command(self, *_args: object) -> dict[str, object]:
            return {"ok": 1}

        async def close(self) -> None:
            return None

    async def collection() -> tuple[Any, Any]:
        return Database(), Collection()

    monkeypatch.setattr(connector, "_collection", collection)
    await connector.test_connection()
    streams = await connector.discover()
    assert streams
    preview = await connector.preview("orders", 10)
    assert preview.records
    extracted = connector.extract(ExtractContext(stream="orders", limit=10, batch_size=10))
    assert [batch async for batch in extracted]
