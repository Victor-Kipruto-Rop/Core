import pytest
from platform_api.orchestration.dag import (
    DagValidationError,
    execution_layers,
    validate_definition,
)


def test_valid_graph_returns_dependency_order_and_parallel_layers() -> None:
    definition = {
        "nodes": [
            {"id": "root-a", "type": "control.start", "config": {}},
            {"id": "root-b", "type": "control.start", "config": {}},
            {"id": "join", "type": "control.end", "config": {}},
        ],
        "edges": [
            {"source": "root-a", "target": "join"},
            {"source": "root-b", "target": "join"},
        ],
    }

    assert validate_definition(definition) == ["root-a", "root-b", "join"]
    assert execution_layers(definition) == [["root-a", "root-b"], ["join"]]


@pytest.mark.parametrize(
    ("definition", "error_code"),
    [
        (
            {
                "nodes": [
                    {"id": "same", "type": "control.start"},
                    {"id": "same", "type": "control.end"},
                ],
                "edges": [],
            },
            "duplicate_node",
        ),
        (
            {
                "nodes": [
                    {"id": "a", "type": "control.start"},
                    {"id": "b", "type": "control.end"},
                ],
                "edges": [{"source": "a", "target": "b"}, {"source": "b", "target": "a"}],
            },
            "cycle",
        ),
        (
            {
                "nodes": [{"id": "future", "type": "transform.aggregate"}],
                "edges": [],
            },
            "task_unavailable",
        ),
    ],
)
def test_invalid_graphs_are_rejected(definition: dict[str, object], error_code: str) -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(definition)

    assert error_code in {item["code"] for item in error.value.errors}


def test_source_node_requires_resource_reference_and_rejects_secret_fields() -> None:
    with pytest.raises(DagValidationError) as missing:
        validate_definition({"nodes": [{"id": "extract", "type": "source.extract"}], "edges": []})
    assert "missing_task_config" in {item["code"] for item in missing.value.errors}

    with pytest.raises(DagValidationError) as secret:
        validate_definition(
            {
                "nodes": [
                    {
                        "id": "extract",
                        "type": "source.extract",
                        "config": {"source_id": "source", "api_token": "must-not-be-here"},
                    }
                ],
                "edges": [],
            }
        )
    assert "inline_secret" in {item["code"] for item in secret.value.errors}


@pytest.mark.parametrize(
    ("task_type", "config", "error_code"),
    [
        ("transform.map", {"operations": []}, "invalid_transform_contract"),
        ("transform.filter", {"operations": []}, "invalid_transform_contract"),
        ("quality.validate", {"rules": []}, "invalid_quality_rule"),
    ],
)
def test_processing_nodes_require_an_effective_configuration(
    task_type: str, config: dict[str, object], error_code: str
) -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(
            {
                "nodes": [{"id": "process", "type": task_type, "config": config}],
                "edges": [],
            }
        )

    assert error_code in {item["code"] for item in error.value.errors}


def test_secret_fields_are_rejected_in_any_node_configuration() -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(
            {
                "nodes": [
                    {
                        "id": "end",
                        "type": "control.end",
                        "config": {"nested": {"authorization": "inline"}},
                    }
                ],
                "edges": [],
            }
        )

    assert "inline_secret" in {item["code"] for item in error.value.errors}


def test_unknown_definition_schema_versions_are_rejected() -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(
            {
                "schema_version": 2,
                "nodes": [{"id": "start", "type": "control.start", "config": {}}],
                "edges": [],
            }
        )

    assert "unsupported_schema_version" in {item["code"] for item in error.value.errors}


def test_connector_outbox_and_delay_tasks_are_available() -> None:
    definition = {
        "nodes": [
            {
                "id": "test-source",
                "type": "source.test_connection",
                "config": {"source_id": "workspace-source"},
            },
            {
                "id": "discover-source",
                "type": "source.discover_schema",
                "config": {"source_id": "workspace-source"},
            },
        ],
        "edges": [{"source": "test-source", "target": "discover-source"}],
    }

    assert validate_definition(definition) == ["test-source", "discover-source"]

    assert validate_definition(
        {
            "nodes": [
                {
                    "id": "emit",
                    "type": "event.emit",
                    "config": {
                        "event_type": "pipeline.source.completed",
                        "payload": {"record_count": 1},
                    },
                }
            ],
            "edges": [],
        }
    ) == ["emit"]

    assert validate_definition(
        {
            "nodes": [
                {
                    "id": "wait",
                    "type": "control.delay",
                    "config": {"seconds": 1},
                }
            ],
            "edges": [],
        }
    ) == ["wait"]


def test_condition_task_requires_upstream_output_and_explicit_branch_edges() -> None:
    definition = {
        "nodes": [
            {"id": "extract", "type": "control.start", "config": {}},
            {
                "id": "condition",
                "type": "control.condition",
                "config": {
                    "operator": "greater_than",
                    "left": {"from_task": "extract", "output": "record_count"},
                    "right": 0,
                },
            },
            {"id": "has-data", "type": "control.end", "config": {}},
            {"id": "empty", "type": "control.end", "config": {}},
        ],
        "edges": [
            {"source": "extract", "target": "condition"},
            {"source": "condition", "target": "has-data", "branch": "true"},
            {"source": "condition", "target": "empty", "branch": "false"},
        ],
    }

    assert validate_definition(definition) == ["extract", "condition", "has-data", "empty"]

    missing_branch = {
        **definition,
        "edges": [*definition["edges"][:1], {"source": "condition", "target": "has-data"}],
    }
    with pytest.raises(DagValidationError) as error:
        validate_definition(missing_branch)
    assert "invalid_condition_branch" in {item["code"] for item in error.value.errors}

    missing_dependency = {
        **definition,
        "edges": definition["edges"][1:],
    }
    with pytest.raises(DagValidationError) as error:
        validate_definition(missing_dependency)
    assert "invalid_condition_reference" in {item["code"] for item in error.value.errors}


@pytest.mark.parametrize(
    ("config", "error_code"),
    [
        ({"operator": [], "left": 1, "right": 0}, "invalid_condition_operator"),
        ({"operator": "greater_than", "left": 1, "right": True}, "invalid_condition_operand"),
        (
            {"operator": "equals", "left": float("inf"), "right": 0},
            "invalid_condition_operand",
        ),
        ({"operator": "is_present", "left": "literal"}, "invalid_condition_operand"),
    ],
)
def test_condition_task_rejects_invalid_expressions(
    config: dict[str, object], error_code: str
) -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(
            {
                "nodes": [{"id": "condition", "type": "control.condition", "config": config}],
                "edges": [],
            }
        )
    assert error_code in {item["code"] for item in error.value.errors}


@pytest.mark.parametrize(
    ("config", "expected_error"),
    [
        ({"event_type": "Invalid Event"}, "invalid_event_type"),
        (
            {"event_type": "pipeline.ready", "payload": ["not", "an", "object"]},
            "invalid_event_payload",
        ),
        (
            {"event_type": "pipeline.ready", "payload": {"content": "x" * 33_000}},
            "event_payload_too_large",
        ),
        (
            {"event_type": "pipeline.ready", "payload": {"api_token": "must-not-be-persisted"}},
            "inline_secret",
        ),
    ],
)
def test_event_task_rejects_unsafe_configuration(
    config: dict[str, object], expected_error: str
) -> None:
    with pytest.raises(DagValidationError) as error:
        validate_definition(
            {
                "nodes": [{"id": "emit", "type": "event.emit", "config": config}],
                "edges": [],
            }
        )
    assert expected_error in {item["code"] for item in error.value.errors}
