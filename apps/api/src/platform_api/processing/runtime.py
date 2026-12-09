from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Protocol, cast

import duckdb
import polars as pl

from .contracts import QualityRule, TransformationContract


@dataclass(frozen=True)
class ProcessingResult:
    valid_records: list[dict[str, object]]
    quarantine_records: list[dict[str, object]]
    valid_record_count: int
    quarantined_record_count: int
    quality_errors: list[dict[str, object]]
    output_checksum: str


class _TypedPolarsOperations(Protocol):
    def with_columns(self, *expressions: pl.Expr) -> pl.DataFrame: ...

    def filter(self, predicate: pl.Expr) -> pl.DataFrame: ...


def _with_columns(frame: pl.DataFrame, expression: pl.Expr) -> pl.DataFrame:
    return cast(_TypedPolarsOperations, frame).with_columns(expression)


def process_records(
    records: list[dict[str, object]],
    *,
    contract: TransformationContract,
    rules: list[QualityRule],
) -> ProcessingResult:
    frame = pl.DataFrame(records or [{}], infer_schema_length=None)
    frame = _apply_operations(frame, contract)
    try:
        duckdb_module = cast(Any, duckdb)
        _profile = duckdb_module.from_polars(frame).select("count(*) AS record_count").fetchone()
    except Exception:
        _profile = None

    valid: list[dict[str, object]] = []
    quarantined: list[dict[str, object]] = []
    quality_errors: list[dict[str, object]] = []
    for index, record in enumerate(frame.to_dicts()):
        failures = _rule_failures(record, rules)
        if failures:
            quarantined_record = dict(record)
            quarantined_record["_quarantine"] = {
                "source_record_index": index,
                "failed_rules": failures,
            }
            quarantined.append(quarantined_record)
            quality_errors.append({"record_index": index, "failed_rules": failures})
        else:
            valid.append(cast(dict[str, object], _json_safe(record)))

    canonical_valid = json.dumps(valid, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    canonical_quarantine = json.dumps(
        quarantined, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    import hashlib

    return ProcessingResult(
        valid_records=valid,
        quarantine_records=quarantined,
        valid_record_count=len(valid),
        quarantined_record_count=len(quarantined),
        quality_errors=quality_errors,
        output_checksum=hashlib.sha256(
            (canonical_valid + "\n" + canonical_quarantine).encode("utf-8")
        ).hexdigest(),
    )


def _apply_operations(
    frame: pl.DataFrame,
    contract: TransformationContract,
) -> pl.DataFrame:
    for operation in contract.operations:
        op = operation["op"]
        if op == "rename":
            frame = frame.rename({str(operation["from"]): str(operation["to"])})
        elif op == "cast":
            column = str(operation["column"])
            dtype = operation["to"]
            if column not in frame.columns:
                continue
            if dtype == "integer":
                frame = _with_columns(frame, pl.col(column).cast(pl.Int64, strict=False))
            elif dtype == "float":
                frame = _with_columns(frame, pl.col(column).cast(pl.Float64, strict=False))
            elif dtype == "string":
                frame = _with_columns(frame, pl.col(column).cast(pl.String, strict=False))
            elif dtype == "boolean":
                frame = _with_columns(frame, pl.col(column).cast(pl.Boolean, strict=False))
        elif op == "filter":
            frame = _filter_frame(frame, operation)
        elif op == "drop":
            column = str(operation["column"])
            if column in frame.columns:
                frame = frame.drop(column)
        elif op == "fill":
            column = str(operation["column"])
            if column in frame.columns:
                frame = _with_columns(frame, pl.col(column).fill_null(operation["value"]))
    return frame


def _filter_frame(frame: pl.DataFrame, operation: dict[str, object]) -> pl.DataFrame:
    column = str(operation["column"])
    if column not in frame.columns:
        return frame
    operator = operation["operator"]
    expression = pl.col(column)
    predicate: pl.Expr
    if operator == "is_present":
        predicate = expression.is_not_null()
    elif operator == "equals":
        predicate = expression.eq(operation["value"])
    elif operator == "not_equals":
        predicate = expression.ne(operation["value"])
    elif operator == "greater_than":
        predicate = expression.gt(operation["value"])
    elif operator == "less_than":
        predicate = expression.lt(operation["value"])
    else:
        return frame
    return cast(_TypedPolarsOperations, frame).filter(predicate)


def _rule_failures(
    record: Mapping[str, object],
    rules: list[QualityRule],
) -> list[str]:
    failures: list[str] = []
    for rule in rules:
        value = record.get(rule.column)
        failed = False
        if rule.rule == "required":
            failed = value is None or (isinstance(value, str) and not value.strip())
        elif rule.rule == "email":
            failed = (
                not isinstance(value, str)
                or re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value) is None
            )
        elif rule.rule == "regex":
            failed = not isinstance(value, str) or re.search(str(rule.value), value) is None
        elif rule.rule == "min":
            failed = not isinstance(value, (int, float)) or cast(float, rule.value) > value
        elif rule.rule == "max":
            failed = not isinstance(value, (int, float)) or cast(float, rule.value) < value
        elif rule.rule == "in":
            raw_choices: object = rule.value
            choices = cast(list[object], raw_choices) if isinstance(raw_choices, list) else []
            failed = value not in choices
        if failed:
            failures.append(f"{rule.column}:{rule.rule}")
    return failures


def _json_safe(value: Any) -> object:
    if isinstance(value, Mapping):
        mapping = cast(Mapping[str, object], value)
        return {str(key): _json_safe(item) for key, item in mapping.items()}
    if isinstance(value, list):
        items = cast(list[object], value)
        return [_json_safe(item) for item in items]
    if hasattr(value, "isoformat"):
        return str(value.isoformat())
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)
