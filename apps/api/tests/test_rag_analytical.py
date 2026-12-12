import hashlib
import io
from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from platform_api.models.dataset import DatasetVersion
from platform_api.rag import analytical_source
from platform_api.rag.analytical import (
    AnalyticalAggregation,
    AnalyticalFilter,
    AnalyticalQuery,
    AnalyticalTable,
    build_analytical_statement,
    query_dataset_table,
)
from platform_shared import Settings
from sqlalchemy.ext.asyncio import AsyncSession


def test_analytical_query_binds_filter_values_and_rejects_unknown_fields() -> None:
    query = AnalyticalQuery(
        columns=["name"],
        filters=[
            AnalyticalFilter(
                field="name",
                operator="eq",
                value="Alice' OR 1=1 --",
            )
        ],
        limit=10,
    )

    statement, parameters = build_analytical_statement(query, {"name"})

    assert statement == 'SELECT "name" FROM dataset_rows WHERE "name" = ? LIMIT 10'
    assert parameters == ["Alice' OR 1=1 --"]
    with pytest.raises(ValueError, match="unknown_dataset_field"):
        build_analytical_statement(query, {"other"})


def test_analytical_query_supports_grouped_aggregates_and_bounded_results() -> None:
    pa_module = cast(Any, pa)  # PyArrow's installed distribution lacks usable static stubs.
    table = cast(
        AnalyticalTable,
        pa_module.Table.from_pylist(
            [
                {"team": "blue", "amount": 4},
                {"team": "blue", "amount": 6},
                {"team": "red", "amount": 3},
            ]
        ),
    )
    query = AnalyticalQuery(
        group_by=["team"],
        aggregations=[
            AnalyticalAggregation(function="count", alias="records"),
            AnalyticalAggregation(function="sum", field="amount", alias="total"),
        ],
        limit=10,
    )

    rows = query_dataset_table(table, query, {"team", "amount"})

    assert {row["team"]: row for row in rows} == {
        "blue": {"team": "blue", "records": 2, "total": 10},
        "red": {"team": "red", "records": 1, "total": 3},
    }


def test_analytical_query_rejects_duplicate_projections_and_invalid_filter_shapes() -> None:
    with pytest.raises(ValueError, match="Selected columns must be unique"):
        AnalyticalQuery(columns=["value", "value"])
    with pytest.raises(ValueError, match="Extra inputs are not permitted"):
        AnalyticalQuery.model_validate({"columns": ["value"], "sql": "DROP TABLE dataset_rows"})

    with pytest.raises(ValueError, match="IN filters require"):
        AnalyticalFilter(field="value", operator="in", value=[])
    with pytest.raises(ValueError, match="Filter values must not exceed"):
        AnalyticalFilter(field="value", operator="eq", value="x" * 4001)


@pytest.mark.asyncio
async def test_local_dataset_snapshot_is_checksum_verified_before_query(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    pa_module = cast(Any, pa)  # PyArrow's installed distribution lacks usable static stubs.
    parquet_module = cast(Any, pq)
    buffer = io.BytesIO()
    parquet_module.write_table(
        pa_module.Table.from_pylist([{"team": "blue", "amount": 4}]),
        buffer,
    )
    content = buffer.getvalue()
    (tmp_path / "snapshot.parquet").write_bytes(content)
    settings = Settings.model_validate({"raw_storage_path": str(tmp_path)})
    monkeypatch.setattr(analytical_source, "get_settings", lambda: settings)
    workspace_id = uuid4()
    version = DatasetVersion(
        workspace_id=workspace_id,
        dataset_id=uuid4(),
        version_number=1,
        storage_uri="snapshot.parquet",
        schema_definition={},
        profile_summary={},
        checksum=hashlib.sha256(content).hexdigest(),
        integrity_status="verified",
    )

    async with AsyncSession() as session:
        table = await analytical_source.load_dataset_table(session, workspace_id, version)

    assert table.to_pylist() == [{"team": "blue", "amount": 4}]
