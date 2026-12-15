# Phase 15 failure detection and recovery

Target controlled recovery workflow. The dependency-failure matrix, idempotency behavior, and measured RTO/RPO remain unverified.

```mermaid
flowchart TD
  Health[Health checks, alerts and service signals] --> Failure{Dependency or worker failure?}
  Failure -->|No| Continue[Continue normal bounded operation]
  Failure -->|Yes| Degraded[Mark affected workflow degraded; preserve authorization]
  Degraded --> Retry{Safe bounded retry or replay supported?}
  Retry -->|No| Escalate[Stop unsafe work and escalate]
  Retry -->|Yes| Idempotency{Idempotency and checkpoint valid?}
  Idempotency -->|No| Escalate
  Idempotency -->|Yes| Recover[Restore dependency or restart worker]
  Recover --> Verify[Verify persisted state, ACLs and duplicate handling]
  Verify -->|Failed| Escalate
  Verify -->|Passed| Resume[Resume authorized work]
  Resume --> Evidence[Record recovery time, data loss and evidence]
  Escalate --> Evidence
```
