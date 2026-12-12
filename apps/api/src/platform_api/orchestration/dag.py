from __future__ import annotations

import json
import math
import re
from collections import defaultdict, deque
from collections.abc import Mapping
from dataclasses import dataclass
from typing import cast

MAX_NODES = 100
MAX_EDGES = 500
MAX_EVENT_PAYLOAD_BYTES = 32_768
_EVENT_TYPE_PATTERN = re.compile(r"[a-z][a-z0-9._-]{0,99}\Z")


@dataclass(frozen=True)
class TaskType:
    key: str
    available: bool
    required_config: frozenset[str] = frozenset()
    label: str = ""
    description: str = ""

    @property
    def category(self) -> str:
        return self.key.partition(".")[0]


def _task_type(
    key: str,
    *,
    available: bool,
    required_config: frozenset[str] = frozenset(),
    label: str,
    description: str,
) -> TaskType:
    return TaskType(key, available, required_config, label, description)


TASK_TYPES: dict[str, TaskType] = {
    "control.start": _task_type(
        "control.start",
        available=True,
        label="Start",
        description="Mark the beginning of a pipeline branch.",
    ),
    "control.end": _task_type(
        "control.end",
        available=True,
        label="End",
        description="Mark the end of a pipeline branch.",
    ),
    "control.join": _task_type(
        "control.join",
        available=True,
        label="Join",
        description="Wait for all connected upstream tasks.",
    ),
    "control.fail": _task_type(
        "control.fail",
        available=True,
        label="Fail pipeline",
        description="Stop the run with a configured, non-sensitive message.",
    ),
    "source.extract": _task_type(
        "source.extract",
        available=True,
        required_config=frozenset({"source_id"}),
        label="Extract source",
        description="Run the configured connector and persist raw-object manifests.",
    ),
    "source.test_connection": _task_type(
        "source.test_connection",
        available=True,
        required_config=frozenset({"source_id"}),
        label="Test connection",
        description="Test a workspace data source using its stored credentials.",
    ),
    "source.discover_schema": _task_type(
        "source.discover_schema",
        available=True,
        required_config=frozenset({"source_id"}),
        label="Discover schema",
        description="Discover and persist the configured source schema.",
    ),
    "storage.verify_manifest": _task_type(
        "storage.verify_manifest",
        available=True,
        label="Verify manifest",
        description="Verify workspace-owned raw-object manifest references.",
    ),
    "storage.verify_checksum": _task_type(
        "storage.verify_checksum",
        available=True,
        label="Verify checksum",
        description="Verify the checksum of workspace-owned raw objects.",
    ),
    "storage.inspect_object": _task_type(
        "storage.inspect_object",
        available=True,
        label="Inspect object",
        description="Inspect metadata for workspace-owned raw objects.",
    ),
    "control.condition": _task_type(
        "control.condition",
        available=True,
        required_config=frozenset({"operator", "left"}),
        label="Condition",
        description="Route downstream work using an upstream output comparison.",
    ),
    "control.delay": _task_type(
        "control.delay",
        available=True,
        required_config=frozenset({"seconds"}),
        label="Delay",
        description="Wait for a bounded duration while honoring cancellation.",
    ),
    "event.emit": _task_type(
        "event.emit",
        available=True,
        required_config=frozenset({"event_type"}),
        label="Emit event",
        description="Write a workspace event to the durable outbox.",
    ),
    "transform.filter": _task_type(
        "transform.filter",
        available=True,
        required_config=frozenset({"operations"}),
        label="Filter records",
        description="Apply the supported record transformation contract.",
    ),
    "transform.map": _task_type(
        "transform.map",
        available=True,
        required_config=frozenset({"operations"}),
        label="Transform records",
        description="Rename, cast, filter, drop, or fill record columns.",
    ),
    "transform.aggregate": _task_type(
        "transform.aggregate",
        available=False,
        label="Aggregate records",
        description="Aggregation execution is not implemented.",
    ),
    "quality.validate": _task_type(
        "quality.validate",
        available=True,
        required_config=frozenset({"rules"}),
        label="Validate data quality",
        description="Validate records and persist failed rows in quarantine.",
    ),
    "embeddings.generate": _task_type(
        "embeddings.generate",
        available=False,
        label="Generate embeddings",
        description="Embedding pipeline execution is not implemented.",
    ),
    "vector.index": _task_type(
        "vector.index",
        available=False,
        label="Index vectors",
        description="Vector indexing pipeline execution is not implemented.",
    ),
    "rag.query": _task_type(
        "rag.query",
        available=False,
        label="Query knowledge base",
        description="RAG pipeline execution is not implemented.",
    ),
}


class DagValidationError(ValueError):
    def __init__(self, errors: list[dict[str, str]]) -> None:
        self.errors = errors
        super().__init__("Pipeline definition is invalid.")


def validate_definition(
    definition: Mapping[str, object],
    *,
    max_nodes: int = MAX_NODES,
    max_edges: int = MAX_EDGES,
) -> list[str]:
    """Validate a stored pipeline definition and return its stable topological order."""
    errors: list[dict[str, str]] = []
    schema_version = definition.get("schema_version", 1)
    if schema_version != 1:
        errors.append(
            {
                "code": "unsupported_schema_version",
                "message": "Only pipeline definition schema version 1 is supported.",
            }
        )
    raw_nodes_value = definition.get("nodes")
    raw_edges_value = definition.get("edges", [])
    raw_nodes = cast(list[object], raw_nodes_value) if isinstance(raw_nodes_value, list) else None
    raw_edges = cast(list[object], raw_edges_value) if isinstance(raw_edges_value, list) else None
    if not isinstance(raw_nodes, list) or not raw_nodes:
        raise DagValidationError(
            [{"code": "nodes_required", "message": "At least one node is required."}]
        )
    if len(raw_nodes) > max_nodes:
        raise DagValidationError(
            [{"code": "node_limit", "message": f"At most {max_nodes} nodes are allowed."}]
        )
    if raw_edges is None:
        raise DagValidationError([{"code": "invalid_edges", "message": "Edges must be a list."}])
    if len(raw_edges) > max_edges:
        raise DagValidationError(
            [{"code": "edge_limit", "message": f"At most {max_edges} edges are allowed."}]
        )

    nodes: dict[str, Mapping[str, object]] = {}
    condition_references: dict[str, str] = {}
    for index, value in enumerate(raw_nodes):
        if not isinstance(value, Mapping):
            errors.append(
                {"code": "invalid_node", "message": f"Node at index {index} must be an object."}
            )
            continue
        node = cast(Mapping[str, object], value)
        node_id = node.get("id")
        task_type = node.get("type")
        if not isinstance(node_id, str) or not node_id.strip():
            errors.append(
                {"code": "invalid_node_id", "message": f"Node at index {index} requires an id."}
            )
            continue
        if node_id in nodes:
            errors.append(
                {"code": "duplicate_node", "message": f"Node id '{node_id}' is duplicated."}
            )
            continue
        nodes[node_id] = node
        if not isinstance(task_type, str) or task_type not in TASK_TYPES:
            errors.append(
                {
                    "code": "unknown_task_type",
                    "message": f"Node '{node_id}' uses an unknown task type.",
                }
            )
            continue
        task = TASK_TYPES[task_type]
        if not task.available:
            errors.append(
                {
                    "code": "task_unavailable",
                    "message": f"Task type '{task_type}' is not available.",
                }
            )
            continue
        config = node.get("config", {})
        if not isinstance(config, Mapping):
            errors.append(
                {
                    "code": "invalid_task_config",
                    "message": f"Node '{node_id}' config must be an object.",
                }
            )
        else:
            config_mapping = cast(Mapping[str, object], config)
            if _contains_sensitive_key(config_mapping):
                errors.append(
                    {
                        "code": "inline_secret",
                        "message": f"Node '{node_id}' must not contain credentials.",
                    }
                )
            missing = task.required_config - set(config_mapping)
            if missing:
                errors.append(
                    {
                        "code": "missing_task_config",
                        "message": f"Node '{node_id}' is missing: {', '.join(sorted(missing))}.",
                    }
                )
            if task_type == "event.emit":
                _validate_event_config(node_id, config_mapping, errors)
            if task_type == "control.condition":
                referenced_node = _validate_condition_config(node_id, config_mapping, errors)
                if referenced_node is not None:
                    condition_references[node_id] = referenced_node
            if task_type == "control.delay":
                seconds = config_mapping.get("seconds")
                if (
                    not isinstance(seconds, (int, float))
                    or isinstance(seconds, bool)
                    or not math.isfinite(float(seconds))
                    or seconds < 0
                    or seconds > 86400
                ):
                    errors.append(
                        {
                            "code": "invalid_delay",
                            "message": "Delay seconds must be a finite number from 0 to 86400.",
                        }
                    )
            if task_type in {"transform.map", "transform.filter"}:
                try:
                    from ..processing.contracts import TransformationContract

                    operations = config_mapping.get("operations")
                    if not isinstance(operations, list) or not operations:
                        raise ValueError("at least one transform operation is required")
                    TransformationContract(operations=cast(list[dict[str, object]], operations))
                except (ValueError, TypeError) as exc:
                    errors.append(
                        {
                            "code": "invalid_transform_contract",
                            "message": str(exc),
                        }
                    )
            if task_type == "quality.validate":
                try:
                    from ..processing.contracts import QualityRule

                    rules = config_mapping.get("rules")
                    if not isinstance(rules, list) or not rules:
                        raise ValueError("at least one quality rule is required")
                    for raw_rule in cast(list[object], rules):
                        if not isinstance(raw_rule, Mapping):
                            raise ValueError("quality rule must be an object")
                        QualityRule.model_validate(raw_rule)
                except (ValueError, TypeError) as exc:
                    errors.append(
                        {
                            "code": "invalid_quality_rule",
                            "message": str(exc),
                        }
                    )

    adjacency: dict[str, list[str]] = defaultdict(list)
    indegree = dict.fromkeys(nodes, 0)
    seen_edges: set[tuple[str, str]] = set()
    for index, value in enumerate(raw_edges):
        if not isinstance(value, Mapping):
            errors.append(
                {"code": "invalid_edge", "message": f"Edge at index {index} must be an object."}
            )
            continue
        edge = cast(Mapping[str, object], value)
        source, target = edge.get("source"), edge.get("target")
        if not isinstance(source, str) or not isinstance(target, str):
            errors.append(
                {
                    "code": "invalid_edge",
                    "message": f"Edge at index {index} needs source and target ids.",
                }
            )
            continue
        if source not in nodes or target not in nodes:
            errors.append(
                {
                    "code": "missing_dependency",
                    "message": f"Edge '{source}' -> '{target}' references a missing node.",
                }
            )
            continue
        if source == target:
            errors.append(
                {"code": "self_edge", "message": f"Node '{source}' cannot depend on itself."}
            )
            continue
        is_condition = nodes[source].get("type") == "control.condition"
        branch = edge.get("branch")
        if is_condition and (not isinstance(branch, str) or branch not in {"true", "false"}):
            errors.append(
                {
                    "code": "invalid_condition_branch",
                    "message": (
                        f"Edge '{source}' -> '{target}' must select the true or false branch."
                    ),
                }
            )
        elif not is_condition and branch is not None:
            errors.append(
                {
                    "code": "unexpected_condition_branch",
                    "message": f"Edge '{source}' -> '{target}' cannot select a condition branch.",
                }
            )
        if (source, target) in seen_edges:
            errors.append(
                {
                    "code": "duplicate_edge",
                    "message": f"Edge '{source}' -> '{target}' is duplicated.",
                }
            )
            continue
        seen_edges.add((source, target))
        adjacency[source].append(target)
        indegree[target] += 1

    for condition_node, referenced_node in condition_references.items():
        if referenced_node not in nodes:
            errors.append(
                {
                    "code": "missing_condition_reference",
                    "message": (f"Condition node '{condition_node}' references a missing task."),
                }
            )
        elif (referenced_node, condition_node) not in seen_edges:
            errors.append(
                {
                    "code": "invalid_condition_reference",
                    "message": (
                        f"Condition node '{condition_node}' must depend directly on "
                        f"'{referenced_node}'."
                    ),
                }
            )

    if errors:
        raise DagValidationError(errors)
    ready = deque(node_id for node_id in nodes if indegree[node_id] == 0)
    order: list[str] = []
    while ready:
        node_id = ready.popleft()
        order.append(node_id)
        for downstream in adjacency[node_id]:
            indegree[downstream] -= 1
            if indegree[downstream] == 0:
                ready.append(downstream)
    if len(order) != len(nodes):
        raise DagValidationError(
            [
                {
                    "code": "cycle",
                    "message": "Pipeline dependencies must form a directed acyclic graph.",
                }
            ]
        )
    return order


def _contains_sensitive_key(value: object) -> bool:
    if isinstance(value, Mapping):
        mapping = cast(Mapping[str, object], value)
        sensitive_parts = ("password", "token", "secret", "api_key", "authorization")
        return any(
            any(part in key.lower() for part in sensitive_parts) or _contains_sensitive_key(item)
            for key, item in mapping.items()
        )
    if isinstance(value, list):
        return any(_contains_sensitive_key(item) for item in cast(list[object], value))
    return False


def _validate_event_config(
    node_id: str, config: Mapping[str, object], errors: list[dict[str, str]]
) -> None:
    event_type = config.get("event_type")
    if not isinstance(event_type, str) or not _EVENT_TYPE_PATTERN.fullmatch(event_type):
        errors.append(
            {
                "code": "invalid_event_type",
                "message": f"Node '{node_id}' requires a valid lowercase event type.",
            }
        )
    payload = config.get("payload", {})
    if not isinstance(payload, Mapping):
        errors.append(
            {
                "code": "invalid_event_payload",
                "message": f"Node '{node_id}' event payload must be an object.",
            }
        )
        return
    try:
        payload_size = len(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    except (TypeError, ValueError):
        errors.append(
            {
                "code": "invalid_event_payload",
                "message": f"Node '{node_id}' event payload must be JSON serializable.",
            }
        )
        return
    if payload_size > MAX_EVENT_PAYLOAD_BYTES:
        errors.append(
            {
                "code": "event_payload_too_large",
                "message": f"Node '{node_id}' event payload exceeds 32 KiB.",
            }
        )


def _validate_condition_config(
    node_id: str,
    config: Mapping[str, object],
    errors: list[dict[str, str]],
) -> str | None:
    operator = config.get("operator")
    supported_operators = {
        "equals",
        "not_equals",
        "greater_than",
        "greater_than_or_equal",
        "less_than",
        "less_than_or_equal",
        "contains",
        "is_present",
        "is_absent",
    }
    if not isinstance(operator, str) or operator not in supported_operators:
        errors.append(
            {
                "code": "invalid_condition_operator",
                "message": f"Condition node '{node_id}' uses an unsupported operator.",
            }
        )
    left = config.get("left")
    referenced_node: str | None = None
    if isinstance(left, Mapping):
        left_mapping = cast(Mapping[str, object], left)
        from_task, output = left_mapping.get("from_task"), left_mapping.get("output")
        if isinstance(from_task, str) and from_task.strip() and isinstance(output, str) and output:
            referenced_node = from_task
        else:
            errors.append(
                {
                    "code": "invalid_condition_operand",
                    "message": (
                        f"Condition node '{node_id}' output references require from_task "
                        "and output."
                    ),
                }
            )
    elif not _is_condition_scalar(left):
        errors.append(
            {
                "code": "invalid_condition_operand",
                "message": (
                    f"Condition node '{node_id}' left operand must be a scalar or output reference."
                ),
            }
        )

    if isinstance(operator, str) and operator in {"is_present", "is_absent"}:
        if "right" in config:
            errors.append(
                {
                    "code": "invalid_condition_operand",
                    "message": (
                        f"Condition node '{node_id}' does not accept a right operand "
                        f"for '{operator}'."
                    ),
                }
            )
        if referenced_node is None:
            errors.append(
                {
                    "code": "invalid_condition_operand",
                    "message": (
                        f"Condition node '{node_id}' requires an output reference for '{operator}'."
                    ),
                }
            )
    elif "right" not in config or (not _is_condition_scalar(config.get("right"))):
        errors.append(
            {
                "code": "invalid_condition_operand",
                "message": f"Condition node '{node_id}' requires a scalar right operand.",
            }
        )

    if (
        isinstance(operator, str)
        and operator
        in {
            "greater_than",
            "greater_than_or_equal",
            "less_than",
            "less_than_or_equal",
        }
        and (
            not isinstance(config.get("right"), (str, int, float))
            or isinstance(config.get("right"), bool)
        )
    ):
        errors.append(
            {
                "code": "invalid_condition_operand",
                "message": f"Condition node '{node_id}' requires a number or string right operand.",
            }
        )
    return referenced_node


def _is_condition_scalar(value: object) -> bool:
    return (
        value is None
        or isinstance(value, (str, int, bool))
        or (isinstance(value, float) and math.isfinite(value))
    )


def execution_layers(definition: Mapping[str, object]) -> list[list[str]]:
    """Return ready-node layers suitable for independent parallel execution."""
    order = validate_definition(definition)
    edges_value = definition.get("edges", [])
    edges = cast(list[object], edges_value) if isinstance(edges_value, list) else []
    depth = dict.fromkeys(order, 0)
    for edge in edges:
        if isinstance(edge, Mapping):
            edge_mapping = cast(Mapping[str, object], edge)
            source, target = edge_mapping.get("source"), edge_mapping.get("target")
            if isinstance(source, str) and isinstance(target, str):
                depth[target] = max(depth[target], depth[source] + 1)
    layers: list[list[str]] = []
    for node_id in order:
        layer = depth[node_id]
        while len(layers) <= layer:
            layers.append([])
        layers[layer].append(node_id)
    return layers
