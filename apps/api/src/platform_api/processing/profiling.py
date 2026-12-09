from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from dataclasses import field as dataclass_field
from typing import cast

from .schema import infer_record_schema, record_value_type

_TYPE_ORDER = ("null", "boolean", "integer", "number", "string", "array", "object")
_PERSONAL_DATA_TOKENS = frozenset(
    {
        "address",
        "birthdate",
        "dob",
        "email",
        "mobile",
        "nationalid",
        "passport",
        "phone",
        "socialsecuritynumber",
        "ssn",
        "taxid",
        "telephone",
    }
)


@dataclass
class _ColumnCounts:
    missing_count: int = 0
    null_count: int = 0
    non_null_count: int = 0
    observed_types: set[str] = dataclass_field(default_factory=lambda: set[str]())


def profile_records(records: Sequence[Mapping[str, object]]) -> dict[str, object]:
    """Summarize field presence and types without retaining record values."""
    schema = infer_record_schema(records)
    properties = schema["properties"]
    if not isinstance(properties, dict):
        raise TypeError("Inferred schema properties must be an object.")
    typed_properties = cast(dict[str, object], properties)
    metrics: dict[str, _ColumnCounts] = {name: _ColumnCounts() for name in typed_properties}

    for record in records:
        for field, column in metrics.items():
            if field not in record:
                column.missing_count += 1
                continue
            value = record[field]
            if value is None:
                column.null_count += 1
                continue
            column.non_null_count += 1
            column.observed_types.add(record_value_type(value))

    columns: list[dict[str, object]] = []
    for field in sorted(typed_properties):
        counts = metrics[field]
        suggestion, reason = suggest_classification(field)
        columns.append(
            {
                "name": field,
                "schema": typed_properties[field],
                "missing_count": counts.missing_count,
                "null_count": counts.null_count,
                "non_null_count": counts.non_null_count,
                "observed_types": [
                    type_name for type_name in _TYPE_ORDER if type_name in counts.observed_types
                ],
                "suggested_classification": suggestion,
                "classification_reason": reason,
                "classification_review_required": suggestion is not None,
            }
        )

    return {
        "profile_version": 1,
        "record_count": len(records),
        "column_count": len(columns),
        "columns": columns,
    }


def suggest_classification(field_name: str) -> tuple[str | None, str | None]:
    tokens = set(re.split(r"[^a-z0-9]+", field_name.casefold()))
    if tokens & _PERSONAL_DATA_TOKENS:
        return "restricted", "Field name matches a personal-data identifier."
    return None, None
