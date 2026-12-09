# Dagster's dynamic graph API is not fully typed in the pinned release.
# Keep dynamic typing confined to this integration boundary.
# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false
import re
from collections.abc import Callable, Mapping
from typing import Any, Protocol, cast

from dagster import (
    DagsterRunStatus,
    DependencyDefinition,
    ExecutorDefinition,
    Field,
    GraphDefinition,
    In,
    OpExecutionContext,
    Out,
    ResourceDefinition,
    op,
)
from dagster._core.definitions.reconstruct import ReconstructableJob
from dagster._core.execution.api import execute_run
from dagster._core.instance import DagsterInstance

from .dag import validate_definition

TaskHandler = Callable[
    [str, Mapping[str, object], Mapping[str, object]],
    Mapping[str, object],
]


class DagsterExecutionResult(Protocol):
    def output_for_node(self, node_name: str, output_name: str = "result") -> object: ...

    run_id: str


def _create_compute_fn(
    handler: TaskHandler,
    node_id: str,
    task_type: str,
    node_config: Mapping[str, object],
    input_names: Mapping[str, str],
) -> Callable[..., dict[str, object]]:
    def execute(context: OpExecutionContext, **inputs: Any) -> dict[str, object]:
        configured = cast(Mapping[str, object], context.op_config).get("node_config", node_config)
        if not isinstance(configured, Mapping):
            raise ValueError("Dagster task config must be an object.")
        resolved_inputs = {
            parent: inputs[input_name]
            for parent, input_name in input_names.items()
            if input_name in inputs
        }
        output = handler(
            task_type,
            {**cast(Mapping[str, object], configured), "_core_node_id": node_id},
            resolved_inputs,
        )
        return dict(output)

    return execute


def build_dagster_job(
    definition: Mapping[str, object],
    handler: TaskHandler,
    *,
    job_name: str = "core_pipeline",
    executor_def: ExecutorDefinition | None = None,
    resource_defs: Mapping[str, ResourceDefinition] | None = None,
) -> Any:
    """Compile a validated Core DAG into trusted Dagster ops without code generation."""
    validate_definition(definition)
    raw_nodes = cast(list[object], definition["nodes"])
    raw_edges = cast(list[object], definition.get("edges", []))
    assert isinstance(raw_nodes, list) and isinstance(raw_edges, list)

    nodes: dict[str, Mapping[str, object]] = {}
    for raw_node in raw_nodes:
        if isinstance(raw_node, Mapping):
            node = cast(Mapping[str, object], raw_node)
            node_id = node.get("id")
            if isinstance(node_id, str):
                nodes[node_id] = node
    upstream: dict[str, list[str]] = {node_id: [] for node_id in nodes}
    branch_requirements: dict[str, dict[str, str]] = {node_id: {} for node_id in nodes}
    for edge in raw_edges:
        if isinstance(edge, Mapping):
            edge_mapping = cast(Mapping[str, object], edge)
            source, target = edge_mapping.get("source"), edge_mapping.get("target")
            if isinstance(source, str) and isinstance(target, str):
                upstream[target].append(source)
                branch = edge_mapping.get("branch")
                if isinstance(branch, str):
                    branch_requirements[target][source] = branch

    aliases = {node_id: _safe_name(node_id) for node_id in nodes}
    if len(set(aliases.values())) != len(aliases):
        raise ValueError("Pipeline node identifiers collide as Dagster operation names.")
    op_definitions = []
    dependencies: dict[str, dict[str, DependencyDefinition]] = {}
    for node_id, node in nodes.items():
        task_type = str(node["type"])
        config = node.get("config", {})
        if not isinstance(config, Mapping):
            raise ValueError(f"Node {node_id} config must be an object.")
        input_names = {
            parent: f"upstream_{index}" for index, parent in enumerate(upstream[node_id])
        }

        operation = op(
            name=aliases[node_id],
            ins={name: In(dict) for name in input_names.values()},
            out=Out(dict),
            config_schema={
                "node_config": Field(
                    dict,
                    is_required=False,
                    default_value={
                        **cast(Mapping[str, object], config),
                        "_core_branch_requirements": branch_requirements[node_id],
                    },
                )
            },
        )(
            _create_compute_fn(
                handler,
                node_id,
                task_type,
                cast(Mapping[str, object], config),
                input_names,
            )
        )
        op_definitions.append(operation)
        if input_names:
            dependencies[aliases[node_id]] = {
                input_names[parent]: DependencyDefinition(aliases[parent])
                for parent in upstream[node_id]
            }

    graph = GraphDefinition(
        name=_safe_name(job_name),
        node_defs=op_definitions,
        dependencies=dependencies,
    )
    return graph.to_job(
        name=_safe_name(job_name),
        executor_def=executor_def,
        resource_defs=resource_defs,
        config={
            "ops": {
                aliases[node_id]: {
                    "config": {
                        "node_config": {
                            **(
                                cast(Mapping[str, object], node["config"])
                                if isinstance(node.get("config"), Mapping)
                                else {}
                            ),
                            "_core_branch_requirements": branch_requirements[node_id],
                        }
                    }
                }
                for node_id, node in nodes.items()
            }
        },
    )


def execute_reconstructable_dagster_job(
    job: ReconstructableJob,
    *,
    run_id: str,
) -> Mapping[str, object]:
    """Run a reconstructable job with Dagster's configured multiprocess executor."""
    dagster_instance = DagsterInstance.get()
    try:
        dagster_run = dagster_instance.create_run_for_job(
            job.get_definition(),
            run_id=run_id,
            job_code_origin=job.get_python_origin(),
        )
        result = execute_run(job, dagster_run, dagster_instance, raise_on_error=True)
        stored_run = dagster_instance.get_run_by_id(run_id)
        if stored_run is None:
            raise RuntimeError("Dagster did not persist the pipeline run.")
        if stored_run.status == DagsterRunStatus.CANCELED:
            persisted_status = stored_run.status.value
        elif not result.success:
            raise RuntimeError("Dagster reported a failed pipeline execution.")
        elif stored_run.status != DagsterRunStatus.SUCCESS:
            raise RuntimeError(
                f"Dagster persisted an unexpected terminal status: {stored_run.status.value}."
            )
        else:
            persisted_status = stored_run.status.value
    finally:
        dagster_instance.dispose()
    return {
        "_dagster_run_id": run_id,
        "_dagster_run_status": persisted_status,
    }


def execute_dagster_job(
    definition: Mapping[str, object],
    handler: TaskHandler,
    *,
    job_name: str = "core_pipeline",
    run_id: str | None = None,
) -> Mapping[str, object]:
    dagster_instance = DagsterInstance.get()
    try:
        result = build_dagster_job(definition, handler, job_name=job_name).execute_in_process(
            instance=dagster_instance,
            run_id=run_id,
        )
        if not result.success:
            raise RuntimeError("Dagster reported a failed pipeline execution.")
        stored_run = dagster_instance.get_run_by_id(result.run_id)
        if stored_run is None:
            raise RuntimeError("Dagster did not persist the pipeline run.")
        if stored_run.status != DagsterRunStatus.SUCCESS:
            raise RuntimeError(
                f"Dagster persisted an unexpected terminal status: {stored_run.status.value}."
            )
        persisted_status = stored_run.status.value
    finally:
        dagster_instance.dispose()
    raw_nodes = cast(list[object], definition["nodes"])
    outputs: dict[str, object] = {}
    typed_result = cast(DagsterExecutionResult, result)
    for node in raw_nodes:
        if isinstance(node, Mapping) and isinstance(node.get("id"), str):
            node_id = str(node["id"])
            outputs[node_id] = typed_result.output_for_node(_safe_name(node_id))
    outputs["_dagster_run_id"] = str(getattr(typed_result, "run_id", ""))
    outputs["_dagster_run_status"] = persisted_status
    return cast(Mapping[str, object], outputs)


def _safe_name(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]", "_", value)
    return cleaned if cleaned and cleaned[0].isalpha() else f"node_{cleaned}"


def is_terminal_dagster_status(status: DagsterRunStatus) -> bool:
    return status in {
        DagsterRunStatus.SUCCESS,
        DagsterRunStatus.FAILURE,
        DagsterRunStatus.CANCELED,
    }


def get_persisted_dagster_status(run_id: str) -> str | None:
    """Read the Dagster instance status for reconciliation with Core state."""
    instance = DagsterInstance.get()
    try:
        run = instance.get_run_by_id(run_id)
        return run.status.value if run is not None else None
    finally:
        instance.dispose()


def request_dagster_run_cancellation(run_id: str) -> None:
    """Mark a running Dagster job as canceling before its task exits."""
    instance = DagsterInstance.get()
    try:
        run = instance.get_run_by_id(run_id)
        if run is None:
            raise RuntimeError("Dagster run is unavailable during cancellation.")
        if run.status in {DagsterRunStatus.CANCELING, DagsterRunStatus.CANCELED}:
            return
        if run.status not in {DagsterRunStatus.STARTING, DagsterRunStatus.STARTED}:
            raise RuntimeError(
                f"Cannot cancel Dagster run from terminal status {run.status.value}."
            )
        instance.report_run_canceling(run, message="Core requested cooperative cancellation.")
    finally:
        instance.dispose()
