from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import cast

_TYPE_ORDER = ("null", "boolean", "integer", "number", "string", "array", "object")


class _SchemaAccumulator:
    def __init__(self) -> None:
        self.types: set[str] = set()
        self.object_properties: dict[str, _SchemaAccumulator] = {}
        self.object_presence: dict[str, int] = {}
        self.object_count = 0
        self.array_items: _SchemaAccumulator | None = None
        self.array_item_count = 0

    def observe(self, value: object) -> None:
        value_type = record_value_type(value)
        self.types.add(value_type)

        if isinstance(value, Mapping):
            self.object_count += 1
            fields = cast(Mapping[object, object], value)
            for field, nested_value in fields.items():
                if not isinstance(field, str):
                    raise TypeError("JSON object fields must be strings.")
                self.object_presence[field] = self.object_presence.get(field, 0) + 1
                self.object_properties.setdefault(field, _SchemaAccumulator()).observe(nested_value)
        elif isinstance(value, list):
            if self.array_items is None:
                self.array_items = _SchemaAccumulator()
            items = cast(list[object], value)
            for item in items:
                self.array_items.observe(item)
                self.array_item_count += 1

    def as_schema(self) -> dict[str, object]:
        observed_types = set(self.types)
        if "integer" in observed_types and "number" in observed_types:
            observed_types.remove("integer")
        schema: dict[str, object] = {"type": _ordered_types(observed_types)}

        if self.object_count:
            schema["properties"] = {
                field: self.object_properties[field].as_schema()
                for field in sorted(self.object_properties)
            }
            schema["required"] = sorted(
                field for field, count in self.object_presence.items() if count == self.object_count
            )

        if "array" in self.types:
            schema["items"] = (
                self.array_items.as_schema()
                if self.array_items is not None and self.array_item_count
                else {}
            )

        return schema


def infer_record_schema(records: Sequence[Mapping[str, object]]) -> dict[str, object]:
    """Infer a JSON Schema object from records without retaining their values."""
    properties: dict[str, _SchemaAccumulator] = {}
    presence_by_field: dict[str, int] = {}
    for record in records:
        for field, value in record.items():
            properties.setdefault(field, _SchemaAccumulator()).observe(value)
            presence_by_field[field] = presence_by_field.get(field, 0) + 1

    return {
        "type": "object",
        "properties": {field: properties[field].as_schema() for field in sorted(properties)},
        "required": sorted(
            field for field, count in presence_by_field.items() if count == len(records)
        ),
    }


def record_value_type(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, Mapping):
        return "object"
    if isinstance(value, list):
        return "array"
    return "string"


def _ordered_types(types: set[str]) -> str | list[str]:
    ordered = [type_name for type_name in _TYPE_ORDER if type_name in types]
    return ordered[0] if len(ordered) == 1 else ordered
