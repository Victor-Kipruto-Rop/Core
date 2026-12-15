# Phase 10 log and trace isolation

```mermaid
flowchart LR
    request[API request] --> correlation[Validated correlation ID]
    request --> trace[OpenTelemetry span with workspace context]
    request --> log[Redacted structured log]
    worker[Background task] --> trace
    worker --> log
    trace --> collector[OpenTelemetry Collector]
    log --> collector
    collector --> tempo[(Tempo)]
    collector --> loki[(Loki)]

    member[Workspace member] -->|monitoring.read| api[Monitoring API]
    api -->|workspace metadata filter| loki
    api -->|workspace trace search| tempo
    other[Different workspace] -.->|no matching records returned| api
```

See [Mermaid source](55-phase10-log-and-trace-isolation.mmd). Correlation-aware
logs and traces flow through the Collector. The Monitoring API applies the
requester's workspace boundary before returning records from Loki or Tempo.
