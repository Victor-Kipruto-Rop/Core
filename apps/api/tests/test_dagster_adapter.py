import json
from collections.abc import Mapping
from pathlib import Path

import pytest
from dagster import DagsterInstance, build_reconstructable_job
from dagster._core.execution.api import execute_run
from platform_api.orchestration import executor
from platform_api.orchestration.dagster_adapter import (
    build_dagster_job,
    execute_dagster_job,
    get_persisted_dagster_status,
    request_dagster_run_cancellation,
)


def _single_node_definition(node_id: str, task_type: str) -> Mapping[str, object]:
    nodes: list[object] = [{"id": node_id, "type": task_type, "config": {}}]
    edges: list[object] = []
    return {"nodes": nodes, "edges": edges}


def test_dagster_execution_persists_core_run_id_and_terminal_status(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dagster_home = tmp_path / "dagster"
    dagster_home.mkdir()
    (dagster_home / "dagster.yaml").write_text("telemetry:\n  enabled: false\n", encoding="utf-8")
    monkeypatch.setenv("DAGSTER_HOME", str(dagster_home))
    run_id = "12345678-1234-5678-1234-567812345678"
    definition = _single_node_definition("start", "control.start")

    def completed_handler(
        task_type: str,
        config: Mapping[str, object],
        inputs: Mapping[str, object],
    ) -> Mapping[str, object]:
        return {"completed": True}

    outputs = execute_dagster_job(
        definition,
        completed_handler,
        run_id=run_id,
    )

    assert outputs["_dagster_run_id"] == run_id
    assert outputs["_dagster_run_status"] == "SUCCESS"
    assert get_persisted_dagster_status(run_id) == "SUCCESS"


def test_dagster_failure_status_remains_available_for_reconciliation(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dagster_home = tmp_path / "dagster"
    dagster_home.mkdir()
    (dagster_home / "dagster.yaml").write_text("telemetry:\n  enabled: false\n", encoding="utf-8")
    monkeypatch.setenv("DAGSTER_HOME", str(dagster_home))
    run_id = "12345678-1234-5678-1234-567812345679"
    definition = _single_node_definition("fail", "control.fail")

    def fail_handler(
        task_type: str,
        config: Mapping[str, object],
        inputs: Mapping[str, object],
    ) -> Mapping[str, object]:
        raise RuntimeError("expected failure")

    with pytest.raises(RuntimeError, match="expected failure"):
        execute_dagster_job(
            definition,
            fail_handler,
            run_id=run_id,
        )

    assert get_persisted_dagster_status(run_id) == "FAILURE"


def test_dagster_cancellation_is_persisted_as_canceled(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dagster_home = tmp_path / "dagster"
    dagster_home.mkdir()
    (dagster_home / "dagster.yaml").write_text("telemetry:\n  enabled: false\n", encoding="utf-8")
    monkeypatch.setenv("DAGSTER_HOME", str(dagster_home))
    run_id = "12345678-1234-5678-1234-567812345681"
    definition = _single_node_definition("start", "control.start")

    def cancel_handler(
        task_type: str,
        config: Mapping[str, object],
        inputs: Mapping[str, object],
    ) -> Mapping[str, object]:
        request_dagster_run_cancellation(run_id)
        raise RuntimeError("Pipeline cancellation was requested.")

    with pytest.raises(RuntimeError, match="Pipeline cancellation was requested"):
        execute_dagster_job(definition, cancel_handler, run_id=run_id)

    assert get_persisted_dagster_status(run_id) == "CANCELED"


def test_dagster_job_executes_real_dependencies_and_passes_outputs() -> None:
    definition = {
        "nodes": [
            {"id": "root-one", "type": "control.start", "config": {"result": "alpha"}},
            {"id": "root-two", "type": "control.start", "config": {"result": "beta"}},
            {"id": "join", "type": "control.end", "config": {}},
        ],
        "edges": [
            {"source": "root-one", "target": "join"},
            {"source": "root-two", "target": "join"},
        ],
    }

    def handler(
        task_type: str,
        config: dict[str, object],
        inputs: dict[str, object],
    ) -> dict[str, object]:
        if task_type == "control.start":
            return {"value": config["result"]}
        return {"values": sorted(str(value["value"]) for value in inputs.values())}

    result = build_dagster_job(definition, handler).execute_in_process()

    assert result.success
    assert result.output_for_node("join") == {"values": ["alpha", "beta"]}


def test_dagster_operation_name_collisions_are_rejected() -> None:
    definition = {
        "nodes": [
            {"id": "node-a", "type": "control.start", "config": {}},
            {"id": "node_a", "type": "control.end", "config": {}},
        ],
        "edges": [],
    }

    with pytest.raises(ValueError, match="collide"):
        build_dagster_job(definition, lambda *_: {})


def test_dagster_compiler_preserves_condition_branch_inputs() -> None:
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

    executed: list[str] = []

    def handler(
        task_type: str,
        config: dict[str, object],
        inputs: dict[str, object],
    ) -> dict[str, object]:
        if executor._should_skip_task(task_type, config, inputs):
            return {"_core_skipped": True}
        if task_type == "control.start":
            executed.append(str(config["_core_node_id"]))
            return {"record_count": 1}
        if task_type == "control.condition":
            executed.append(str(config["_core_node_id"]))
            extract = inputs.get("extract")
            return {"condition": isinstance(extract, dict) and extract.get("record_count") == 1}
        executed.append(str(config["_core_node_id"]))
        return {
            "inputs": sorted(inputs),
            "branch_requirements": config["_core_branch_requirements"],
        }

    result = build_dagster_job(definition, handler).execute_in_process()

    assert result.success
    assert result.output_for_node("has_data") == {
        "inputs": ["condition"],
        "branch_requirements": {"condition": "true"},
    }
    assert result.output_for_node("empty") == {"_core_skipped": True}
    assert executed == ["extract", "condition", "has-data"]


@pytest.mark.parametrize(
    ("max_concurrent", "duration_seconds", "expect_overlap"),
    [(2, 4.0, True), (1, 0.5, False)],
)
def test_reconstructable_multiprocess_job_respects_parallelism_limit(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    max_concurrent: int,
    duration_seconds: float,
    expect_overlap: bool,
) -> None:
    dagster_home = tmp_path / "dagster"
    dagster_home.mkdir()
    (dagster_home / "dagster.yaml").write_text("telemetry:\n  enabled: false\n", encoding="utf-8")
    monkeypatch.setenv("DAGSTER_HOME", str(dagster_home))
    output_directory = tmp_path / "timings"
    output_directory.mkdir()
    reconstructable_job = build_reconstructable_job(
        "dagster_reconstructable_fixture",
        "reconstruct_parallel_probe_job",
        reconstructable_args=(str(output_directory), max_concurrent, duration_seconds),
        reconstructor_working_directory=str(Path(__file__).parent),
    )
    run_id = "12345678-1234-5678-1234-567812345680"

    with DagsterInstance.get() as instance:
        dagster_run = instance.create_run_for_job(
            reconstructable_job.get_definition(),
            run_id=run_id,
            job_code_origin=reconstructable_job.get_python_origin(),
        )
        result = execute_run(reconstructable_job, dagster_run, instance, raise_on_error=True)

    assert result.success
    timings = [
        json.loads(Path(output_directory, f"{node_id}.json").read_text(encoding="utf-8"))
        for node_id in ("first", "second")
    ]
    overlaps = max(timing["started_at"] for timing in timings) < min(
        timing["finished_at"] for timing in timings
    )
    assert overlaps is expect_overlap
    assert [timing["value"] for timing in timings] == ["alpha", "beta"]
    assert json.loads(Path(output_directory, "join.json").read_text(encoding="utf-8")) == {
        "first": "alpha",
        "second": "beta",
    }
