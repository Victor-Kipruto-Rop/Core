# Phase 10 failure and recovery

```mermaid
sequenceDiagram
    participant Redis
    participant Exporter as Redis exporter
    participant Prometheus
    participant Alertmanager
    participant API as FastAPI readiness
    participant Operator

    Redis->>Exporter: Connection fails
    Exporter-->>Prometheus: redis_up = 0
    API-->>Operator: Readiness reports unavailable dependency
    Prometheus->>Prometheus: CoreRedisUnavailable fires after 1 minute
    Prometheus->>Alertmanager: Send firing alert
    Operator->>API: Acknowledge and silence through admin API
    Operator->>Redis: Restart without deleting persistent volume
    Exporter-->>Prometheus: redis_up = 1
    API-->>Operator: Readiness returns healthy
    Prometheus->>Alertmanager: Alert resolves
```

See [Mermaid source](59-phase10-failure-and-recovery.mmd). The isolated
acceptance workflow stopped Redis without removing its volume, observed
readiness failure and a firing alert, then restarted Redis and verified
readiness recovery and alert resolution.
