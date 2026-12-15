# Phase 10 performance verification

```mermaid
flowchart LR
    input[Deterministic synthetic records] --> sizes[10k, 100k, and 1m workloads]
    sizes --> baseline[Uninstrumented processing]
    sizes --> measured[Processing with Celery metrics]
    baseline --> compare[Compare p95 latency and CPU time]
    measured --> compare
    sizes --> memory[Peak process RSS]
    measured --> cardinality[Metric series and label audit]
    compare --> gate{Latency and overhead thresholds}
    memory --> gate
    cardinality --> gate
    gate -->|pass| evidence[Record measured evidence]
    gate -->|fail| investigate[Investigate and repeat]
```

See [Mermaid source](61-phase10-performance-verification.mmd). The benchmark
compares instrumented and baseline processing at the required catalog sizes,
measuring latency, CPU, peak RSS, metric-series cardinality, and label safety
against explicit thresholds.
