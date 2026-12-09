import hashlib
import json
import tempfile
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from platform_api.api.v1.endpoints.processing import ProcessingRunCreate, create_processing_run
from platform_api.connectors.storage import LocalRawObjectStore
from platform_api.core.auth import Principal
from platform_api.core.workspace_context import WorkspaceContext
from platform_api.models.dataset import Dataset, DatasetVersion
from platform_api.models.processing import ProcessingRun
from platform_api.orchestration.dag import DagValidationError, validate_definition
from platform_api.processing.contracts import (
    QualityRule,
    TransformationContract,
    compile_transform_contract,
)
from platform_api.processing.runtime import process_records


def test_processing_contract_rejects_unknown_transform() -> None:
    with pytest.raises(ValueError, match="Unsupported transform"):
        TransformationContract(
            operations=[{"op": "drop_database"}],
        )


def test_processing_contract_requires_typed_rename_and_cast() -> None:
    with pytest.raises(ValueError, match="rename"):
        TransformationContract(
            operations=[{"op": "rename", "from": "first_name"}],
        )
    with pytest.raises(ValueError, match="cast"):
        TransformationContract(
            operations=[{"op": "cast", "column": "age"}],
        )


def test_quality_rules_split_valid_and_invalid_rows() -> None:
    records = [
        {"id": 1, "email": "valid@example.com", "age": 25},
        {"id": 2, "email": "not-an-email", "age": -4},
        {"id": 3, "email": "bad-email", "age": 30},
    ]

    result = process_records(
        records,
        contract=TransformationContract(
            operations=[
                {"op": "rename", "from": "email", "to": "email_address"},
                {"op": "cast", "column": "age", "to": "integer"},
            ]
        ),
        rules=[
            QualityRule(column="email_address", rule="email"),
            QualityRule(column="age", rule="required"),
            QualityRule(column="age", rule="min", value=0),
        ],
    )

    assert result.valid_record_count == 1
    assert result.quarantined_record_count == 2
    assert result.valid_records == [{"id": 1, "email_address": "valid@example.com", "age": 25}]
    assert result.quarantine_records[0]["_quarantine"]["failed_rules"] == [
        "email_address:email",
        "age:min",
    ]


def test_processing_contract_compiles_deterministically() -> None:
    contract = TransformationContract(
        operations=[
            {"op": "rename", "from": "email", "to": "email_address"},
            {"op": "cast", "column": "age", "to": "integer"},
        ]
    )

    first = compile_transform_contract(contract)
    second = compile_transform_contract(contract)

    assert first == second
    assert first["schema_version"] == 1
    assert [item["op"] for item in first["operations"]] == ["rename", "cast"]


@pytest.mark.asyncio
async def test_processing_output_round_trips_through_real_local_storage() -> None:
    with tempfile.TemporaryDirectory() as directory:
        store = LocalRawObjectStore(directory)
        payload = b'[{"email":"valid@example.com","age":25}]'
        stored = await store.put(
            "processing/test/output.json",
            payload,
            "application/json",
        )
        path = Path(directory) / stored.object_key

        assert path.read_bytes() == payload
        assert stored.byte_size == len(payload)
        assert stored.checksum_sha256


@pytest.mark.asyncio
async def test_processing_dataset_version_checksum_matches_parquet_object(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import pyarrow.parquet as parquet

    workspace_id = uuid4()
    principal = Principal("test-user", "user", "subject", "issuer", "user@example.test", "User")
    context = WorkspaceContext(
        principal=principal,
        workspace=SimpleNamespace(id=workspace_id, status="active"),
        membership=SimpleNamespace(user_id=uuid4()),
        role=SimpleNamespace(id=uuid4(), key="owner"),
        permissions=frozenset({"datasets.create"}),
        correlation_id="processing-test",
    )

    class Session:
        def __init__(self) -> None:
            self.rows: list[object] = []

        def add(self, row: object) -> None:
            self.rows.append(row)

        async def flush(self) -> None:
            for row in self.rows:
                if isinstance(row, (ProcessingRun, Dataset)) and row.id is None:
                    row.id = uuid4()

        async def scalar(self, _query: object) -> None:
            return None

        async def commit(self) -> None:
            return None

        async def rollback(self) -> None:
            return None

    session = Session()
    monkeypatch.setattr(
        "platform_api.connectors.storage.LocalRawObjectStore",
        lambda: LocalRawObjectStore(tmp_path),
    )

    response = await create_processing_run(
        workspace_id,
        ProcessingRunCreate(
            name="Verified parquet",
            records=[{"email": "valid@example.test"}, {"email": "invalid"}],
            rules=[{"column": "email", "rule": "email"}],
        ),
        context,
        session,
    )

    version = next(row for row in session.rows if isinstance(row, DatasetVersion))
    parquet_bytes = (tmp_path / version.storage_uri).read_bytes()
    assert version.checksum == hashlib.sha256(parquet_bytes).hexdigest()
    manifest = json.loads((tmp_path / version.manifest_reference).read_text())
    assert manifest["workspace_id"] == str(workspace_id)
    assert manifest["version_number"] == version.version_number
    assert manifest["objects"][0]["key"] == version.storage_uri
    assert manifest["objects"][0]["checksum_sha256"] == version.checksum
    assert parquet.read_table(tmp_path / version.storage_uri).to_pylist() == [
        {"email": "valid@example.test"}
    ]
    assert response["data"]["valid_record_count"] == 1
    assert response["data"]["quarantine_record_count"] == 1


def test_processing_dag_nodes_are_available_with_valid_configs() -> None:
    definition = {
        "nodes": [
            {
                "id": "transform",
                "type": "transform.map",
                "config": {
                    "manifest_ids": ["9b6d3aa6-d9b9-4c8b-a2d1-b14bc86a8a34"],
                    "operations": [{"op": "cast", "column": "age", "to": "integer"}],
                },
            },
            {
                "id": "quality",
                "type": "quality.validate",
                "config": {
                    "manifest_ids": ["9b6d3aa6-d9b9-4c8b-a2d1-b14bc86a8a34"],
                    "rules": [{"column": "email", "rule": "email"}],
                },
            },
        ],
        "edges": [{"source": "transform", "target": "quality"}],
    }

    assert validate_definition(definition) == ["transform", "quality"]


@pytest.mark.parametrize(
    ("task_type", "config"),
    [
        ("transform.map", {"operations": [{"op": "drop_database"}]}),
        ("quality.validate", {"rules": [{"column": "email", "rule": "unknown"}]}),
        ("transform.map", {"operations": [{"op": "rename", "from": "a"}]}),
    ],
)
def test_processing_dag_rejects_invalid_contracts(
    task_type: str,
    config: dict[str, object],
) -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(
            {
                "nodes": [{"id": "processing", "type": task_type, "config": config}],
                "edges": [],
            }
        )

    codes = {item["code"] for item in error.value.errors}
    assert codes & {"invalid_transform_contract", "invalid_quality_rule"}
