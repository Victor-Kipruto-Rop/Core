# Phase 06 opt-in distributed runtime

The default single-host path remains documented in [flowchart 44](44-phase06-current-orchestration-runtime.md). This opt-in path passed a local separate-container probe on 2026-12-09. Physical multi-host deployment and recovery remain unverified.

```mermaid
flowchart LR
    API[Core API and run dispatcher] --> CORE[(Core PostgreSQL database)]
    BEAT[Singleton Beat scheduler] --> CORE
    API --> REDIS[(Redis broker)]
    REDIS --> RUN[Core run worker]
    RUN --> DAG[(Separate Dagster PostgreSQL database)]
    RUN --> REDIS
    REDIS --> STEP1[Dagster step worker host A]
    REDIS --> STEP2[Dagster step worker host B]
    STEP1 --> DAG
    STEP2 --> DAG
    STEP1 --> S3[(Private S3-compatible output bucket)]
    S3 --> STEP2
    STEP1 --> CORE
    STEP2 --> CORE
```
