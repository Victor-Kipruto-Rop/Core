from platform_api.api.v1.endpoints.pipelines import _definition_changed_paths


def test_pipeline_definition_diff_reports_nested_changes_and_added_nodes() -> None:
    base = {
        "nodes": [
            {"id": "extract", "config": {"mode": "full_refresh"}},
        ],
        "edges": [],
    }
    target = {
        "nodes": [
            {"id": "extract", "config": {"mode": "incremental"}},
            {"id": "verify", "config": {}},
        ],
        "edges": [],
    }

    assert _definition_changed_paths(base, target) == [
        "$.nodes[0].config.mode",
        "$.nodes[1]",
    ]


def test_pipeline_definition_diff_distinguishes_boolean_and_numeric_values() -> None:
    assert _definition_changed_paths({"enabled": True}, {"enabled": 1}) == ["$.enabled"]
