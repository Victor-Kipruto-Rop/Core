"""Bounded, parameterized analytical queries over authorized dataset snapshots."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal, Protocol, cast

import duckdb
from pydantic import BaseModel, ConfigDict, Field, model_validator

AnalyticalScalar = str | int | float | bool | None
FilterOperator = Literal["eq", "ne", "gt", "gte", "lt", "lte", "in", "is_null", "not_null"]
AggregateFunction = Literal["count", "sum", "avg", "min", "max"]

_FILTER_SQL: dict[FilterOperator, str] = {
    "eq": "=",
    "ne": "!=",
    "gt": ">",
    "gte": ">=",
    "lt": "<",
    "lte": "<=",
}


class AnalyticalTable(Protocol):
    def to_pylist(self) -> list[dict[str, object]]: ...


class _DuckDBRelation(Protocol):
    def to_arrow_table(self) -> AnalyticalTable: ...


class _DuckDBConnection(Protocol):
    def register(self, name: str, python_object: object) -> None: ...

    def sql(self, query: str, *, params: Sequence[object]) -> _DuckDBRelation: ...

    def close(self) -> None: ...


class _DuckDBModule(Protocol):
    Error: type[Exception]

    def connect(self, *, database: str, config: dict[str, str]) -> _DuckDBConnection: ...


class AnalyticalFilter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=255)
    operator: FilterOperator
    value: AnalyticalScalar | list[AnalyticalScalar] = None

    @model_validator(mode="after")
    def validate_value(self) -> AnalyticalFilter:
        if self.operator in {"is_null", "not_null"}:
            if self.value is not None:
                raise ValueError("Null filters must not include a value")
        elif self.operator == "in":
            if not isinstance(self.value, list) or not self.value or len(self.value) > 50:
                raise ValueError("IN filters require between 1 and 50 values")
            if any(isinstance(item, str) and len(item) > 4000 for item in self.value):
                raise ValueError("Filter values must not exceed 4000 characters")
        elif isinstance(self.value, list) or self.value is None:
            raise ValueError("This filter requires one scalar value")
        elif isinstance(self.value, str) and len(self.value) > 4000:
            raise ValueError("Filter values must not exceed 4000 characters")
        return self


class AnalyticalAggregation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    function: AggregateFunction
    field: str | None = Field(default=None, min_length=1, max_length=255)
    alias: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z_][A-Za-z0-9_]*$")

    @model_validator(mode="after")
    def validate_field(self) -> AnalyticalAggregation:
        if self.function == "count":
            return self
        if self.field is None:
            raise ValueError("This aggregation requires a field")
        return self


def _new_filters() -> list[AnalyticalFilter]:
    return []


def _new_aggregations() -> list[AnalyticalAggregation]:
    return []


class AnalyticalQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")

    columns: list[str] = Field(default_factory=list, max_length=50)
    filters: list[AnalyticalFilter] = Field(default_factory=_new_filters, max_length=50)
    group_by: list[str] = Field(default_factory=list, max_length=20)
    aggregations: list[AnalyticalAggregation] = Field(
        default_factory=_new_aggregations,
        max_length=20,
    )
    limit: int = Field(default=100, ge=1, le=100)

    @model_validator(mode="after")
    def validate_projection(self) -> AnalyticalQuery:
        if not self.columns and not self.group_by and not self.aggregations:
            raise ValueError("Select columns or request an aggregation")
        if len(set(self.columns)) != len(self.columns):
            raise ValueError("Selected columns must be unique")
        if len(set(self.group_by)) != len(self.group_by):
            raise ValueError("Group-by columns must be unique")
        if len({item.alias for item in self.aggregations}) != len(self.aggregations):
            raise ValueError("Aggregation aliases must be unique")
        if self.aggregations and self.columns and set(self.columns) != set(self.group_by):
            raise ValueError("When aggregating, selected columns must match group-by columns")
        if self.group_by and not self.aggregations and self.columns:
            if set(self.columns) != set(self.group_by):
                raise ValueError("Selected columns must match group-by columns")
        return self


def build_analytical_statement(
    query: AnalyticalQuery,
    allowed_fields: set[str],
) -> tuple[str, list[object]]:
    requested_fields = (
        set(query.columns)
        | set(query.group_by)
        | {item.field for item in query.aggregations if item.field is not None}
        | {item.field for item in query.filters}
    )
    if not requested_fields <= allowed_fields:
        raise ValueError("unknown_dataset_field")

    selected_fields = query.group_by if query.aggregations else query.columns or query.group_by
    selections = [_quote_identifier(field) for field in selected_fields]
    for aggregation in query.aggregations:
        operand = (
            "*"
            if aggregation.function == "count" and aggregation.field is None
            else _quote_identifier(aggregation.field or "")
        )
        selections.append(
            f"{aggregation.function.upper()}({operand}) AS {_quote_identifier(aggregation.alias)}"
        )

    # Identifiers here are quoted dataset schema fields; all user values remain bound parameters.
    sql = f"SELECT {', '.join(selections)} FROM dataset_rows"  # noqa: S608
    parameters: list[object] = []
    if query.filters:
        predicates: list[str] = []
        for item in query.filters:
            field = _quote_identifier(item.field)
            if item.operator == "is_null":
                predicates.append(f"{field} IS NULL")
            elif item.operator == "not_null":
                predicates.append(f"{field} IS NOT NULL")
            elif item.operator == "in":
                values = item.value
                if not isinstance(values, list):
                    raise ValueError("invalid_in_filter")
                predicates.append(f"{field} IN ({', '.join('?' for _ in values)})")
                parameters.extend(values)
            else:
                predicates.append(f"{field} {_FILTER_SQL[item.operator]} ?")
                parameters.append(item.value)
        sql += f" WHERE {' AND '.join(predicates)}"
    if query.group_by:
        sql += " GROUP BY " + ", ".join(_quote_identifier(field) for field in query.group_by)
    sql += f" LIMIT {query.limit}"
    return sql, parameters


def query_dataset_table(
    table: AnalyticalTable,
    query: AnalyticalQuery,
    allowed_fields: set[str],
) -> list[dict[str, object]]:
    sql, parameters = build_analytical_statement(query, allowed_fields)
    duckdb_module = cast(_DuckDBModule, duckdb)
    connection = duckdb_module.connect(
        database=":memory:",
        config={
            "enable_external_access": "false",
            "memory_limit": "256MB",
            "threads": "1",
        },
    )
    try:
        connection.register("dataset_rows", table)
        try:
            result = connection.sql(sql, params=parameters).to_arrow_table()
        except duckdb_module.Error as exc:
            raise ValueError("invalid_analytical_query") from exc
        return result.to_pylist()
    finally:
        connection.close()


def _quote_identifier(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'
