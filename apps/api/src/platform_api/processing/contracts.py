from __future__ import annotations

import hashlib
import json
from typing import Literal, cast

from pydantic import BaseModel, ConfigDict, Field, model_validator

# Pydantic dynamic JSON operations are intentionally typed at runtime.
# pyright: reportUnknownVariableType=false, reportUnnecessaryCast=false


class QualityRule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    column: str = Field(min_length=1, max_length=255)
    rule: Literal["required", "email", "regex", "min", "max", "in"]
    value: object | None = None

    @model_validator(mode="after")
    def validate_value(self) -> QualityRule:
        if self.rule in {"regex", "in"} and self.value is None:
            raise ValueError(f"{self.rule} quality rule requires a value")
        if self.rule in {"min", "max"} and not isinstance(self.value, (int, float)):
            raise ValueError(f"{self.rule} quality rule requires a numeric value")
        return self


class TransformationContract(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operations: list[dict[str, object]] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def validate_operations(self) -> TransformationContract:
        operations = cast(list[dict[str, object]], self.operations)
        for operation in operations:
            op = operation.get("op")
            if op not in {"rename", "cast", "filter", "drop", "fill"}:
                raise ValueError(f"Unsupported transform: {op}")
            if op == "rename" and (
                not isinstance(operation.get("from"), str)
                or not isinstance(operation.get("to"), str)
            ):
                raise ValueError("rename transform requires from and to")
            if op == "cast" and (
                not isinstance(operation.get("column"), str)
                or operation.get("to") not in {"integer", "float", "string", "boolean"}
            ):
                raise ValueError("cast transform requires column and a supported to type")
            if op == "filter" and (
                not isinstance(operation.get("column"), str)
                or operation.get("operator")
                not in {"equals", "not_equals", "greater_than", "less_than", "is_present"}
            ):
                raise ValueError("filter transform is incomplete")
            if op == "drop" and not isinstance(operation.get("column"), str):
                raise ValueError("drop transform requires column")
            if op == "fill" and (
                not isinstance(operation.get("column"), str) or "value" not in operation
            ):
                raise ValueError("fill transform requires column and value")
        return self


def compile_transform_contract(contract: TransformationContract) -> dict[str, object]:
    document: dict[str, object] = {
        "schema_version": 1,
        "operations": [dict(operation) for operation in contract.operations],
    }
    canonical = json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    document["checksum_sha256"] = hashlib.sha256(canonical.encode()).hexdigest()
    return document
