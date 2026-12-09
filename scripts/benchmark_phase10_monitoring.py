import json
import math
import resource
import statistics
import time

from platform_api.monitoring.metrics import metrics_content, record_celery_task
from platform_api.processing.contracts import QualityRule, TransformationContract
from platform_api.processing.runtime import process_records

LATENCY_LIMIT_SECONDS = {10_000: 2.0, 100_000: 10.0, 1_000_000: 60.0}
MEMORY_LIMIT_MIB = 3072
INSTRUMENTATION_CPU_OVERHEAD_LIMIT_PERCENT = 5.0
METRIC_SERIES_LIMIT = 100
METRIC_RECORDING_ITERATIONS = 100_000
METRIC_RECORDING_SAMPLES = 10


def _percentile(samples: list[float], percentile: float) -> float:
    ordered = sorted(samples)
    index = max(0, math.ceil(percentile / 100 * len(ordered)) - 1)
    return ordered[index]


def _celery_series() -> tuple[int, bool]:
    content = metrics_content()[0].decode()
    series = {
        line.split(maxsplit=1)[0]
        for line in content.splitlines()
        if line.startswith("core_celery_") and not line.startswith("#")
    }
    workspace_labels = any(
        "workspace_id" in line or "dataset_id" in line or "record_id" in line
        for line in content.splitlines()
        if line.startswith("core_celery_") and not line.startswith("#")
    )
    return len(series), workspace_labels


def _metric_recording_cpu_seconds_per_task() -> float:
    baseline_seconds: list[float] = []
    instrumented_seconds: list[float] = []
    for sample_index in range(METRIC_RECORDING_SAMPLES):
        order = (False, True) if sample_index % 2 == 0 else (True, False)
        for instrumented in order:
            start_cpu = time.process_time()
            if instrumented:
                for _ in range(METRIC_RECORDING_ITERATIONS):
                    record_celery_task("execute_pipeline_run", "SUCCESS", 1.0)
            else:
                for _ in range(METRIC_RECORDING_ITERATIONS):
                    pass
            elapsed = time.process_time() - start_cpu
            (instrumented_seconds if instrumented else baseline_seconds).append(elapsed)
    baseline_median = statistics.median(baseline_seconds)
    instrumented_median = statistics.median(instrumented_seconds)
    return max(0.0, instrumented_median - baseline_median) / METRIC_RECORDING_ITERATIONS


def _measure(records: list[dict[str, object]], samples: int) -> dict[str, object]:
    contract = TransformationContract()
    rules = [
        QualityRule(column="record_id", rule="required"),
        QualityRule(column="event_count", rule="min", value=0),
    ]
    wall_seconds = {"baseline": [], "instrumented": []}
    cpu_seconds = {"baseline": [], "instrumented": []}

    for sample_index in range(samples):
        order = (False, True) if sample_index % 2 == 0 else (True, False)
        for instrumented in order:
            start_wall = time.perf_counter()
            start_cpu = time.process_time()
            result = process_records(records, contract=contract, rules=rules)
            processing_seconds = time.perf_counter() - start_wall
            if instrumented:
                record_celery_task(
                    "execute_pipeline_run",
                    "SUCCESS",
                    processing_seconds,
                )
            total_wall_seconds = time.perf_counter() - start_wall
            total_cpu_seconds = time.process_time() - start_cpu
            mode = "instrumented" if instrumented else "baseline"
            wall_seconds[mode].append(total_wall_seconds)
            cpu_seconds[mode].append(total_cpu_seconds)
            if result.valid_record_count != len(records) or result.quarantined_record_count != 0:
                raise AssertionError("Synthetic processing result did not match its input size.")
            del result

    baseline_median_wall = statistics.median(wall_seconds["baseline"])
    instrumented_median_wall = statistics.median(wall_seconds["instrumented"])
    wall_overhead_percent = (
        (instrumented_median_wall - baseline_median_wall) / baseline_median_wall * 100
        if baseline_median_wall
        else 0.0
    )
    baseline_median_cpu = statistics.median(cpu_seconds["baseline"])
    instrumented_median_cpu = statistics.median(cpu_seconds["instrumented"])
    # A task emits this metric once, so isolate one write from the processing CPU baseline.
    metric_cpu_seconds_per_task = _metric_recording_cpu_seconds_per_task()
    cpu_overhead_percent = (
        metric_cpu_seconds_per_task / baseline_median_cpu * 100 if baseline_median_cpu else 0.0
    )
    series_count, workspace_labels = _celery_series()
    peak_memory_mib = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    count = len(records)
    latency_limit = LATENCY_LIMIT_SECONDS[count]
    return {
        "records": count,
        "samples_per_mode": samples,
        "baseline_p95_seconds": round(_percentile(wall_seconds["baseline"], 95), 4),
        "instrumented_p95_seconds": round(_percentile(wall_seconds["instrumented"], 95), 4),
        "baseline_median_cpu_seconds": round(baseline_median_cpu, 4),
        "instrumented_median_cpu_seconds": round(instrumented_median_cpu, 4),
        "instrumentation_cpu_overhead_percent": round(cpu_overhead_percent, 2),
        "instrumentation_wall_median_overhead_percent": round(wall_overhead_percent, 2),
        "metric_recording_cpu_microseconds_per_task": round(
            metric_cpu_seconds_per_task * 1_000_000,
            3,
        ),
        "peak_process_rss_mib": round(peak_memory_mib, 1),
        "celery_metric_series": series_count,
        "workspace_specific_metric_labels": workspace_labels,
        "thresholds": {
            "p95_seconds": latency_limit,
            "peak_process_rss_mib": MEMORY_LIMIT_MIB,
            "instrumentation_cpu_overhead_percent": INSTRUMENTATION_CPU_OVERHEAD_LIMIT_PERCENT,
            "celery_metric_series": METRIC_SERIES_LIMIT,
        },
        "passed": (
            _percentile(wall_seconds["instrumented"], 95) <= latency_limit
            and peak_memory_mib <= MEMORY_LIMIT_MIB
            and cpu_overhead_percent <= INSTRUMENTATION_CPU_OVERHEAD_LIMIT_PERCENT
            and series_count <= METRIC_SERIES_LIMIT
            and not workspace_labels
        ),
    }


def main() -> None:
    results = []
    for count in (10_000, 100_000, 1_000_000):
        records: list[dict[str, object]] = [
            {
                "record_id": f"record-{index}",
                "event_count": index % 20,
                "state": "ready",
            }
            for index in range(count)
        ]
        results.append(_measure(records, samples=10))
        del records
    print(json.dumps(results, indent=2))
    if not all(bool(result["passed"]) for result in results):
        raise SystemExit("One or more Phase 10 performance thresholds were not met.")


if __name__ == "__main__":
    main()
