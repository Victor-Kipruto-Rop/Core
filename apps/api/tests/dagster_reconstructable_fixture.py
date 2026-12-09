import json
import time
from pathlib import Path

from dagster import (
    In,
    JobDefinition,
    OpExecutionContext,
    Out,
    graph,
    multiprocess_executor,
    op,
)


def reconstruct_parallel_probe_job(
    output_directory: str,
    max_concurrent: int,
    duration_seconds: float,
) -> JobDefinition:
    def create_probe(node_id: str):
        @op(name=node_id, config_schema={"value": str}, out=Out(dict))
        def probe(context: OpExecutionContext) -> dict[str, str]:
            started_at = time.monotonic()
            time.sleep(duration_seconds)
            Path(output_directory, f"{node_id}.json").write_text(
                json.dumps(
                    {
                        "started_at": started_at,
                        "finished_at": time.monotonic(),
                        "value": context.op_config["value"],
                    }
                ),
                encoding="utf-8",
            )
            return {"value": str(context.op_config["value"])}

        return probe

    first = create_probe("first")
    second = create_probe("second")

    @op(ins={"first_output": In(dict), "second_output": In(dict)}, out=Out(dict))
    def join(first_output: dict[str, str], second_output: dict[str, str]) -> dict[str, str]:
        values = {
            "first": first_output["value"],
            "second": second_output["value"],
        }
        Path(output_directory, "join.json").write_text(json.dumps(values), encoding="utf-8")
        return values

    @graph
    def parallel_probe() -> None:
        join(first(), second())

    # The pinned Dagster GraphDefinition.to_job API has incomplete member typing.
    return parallel_probe.to_job(  # pyright: ignore[reportUnknownMemberType]
        config={
            "ops": {
                "first": {"config": {"value": "alpha"}},
                "second": {"config": {"value": "beta"}},
            }
        },
        executor_def=multiprocess_executor.configured({"max_concurrent": max_concurrent}),
    )
