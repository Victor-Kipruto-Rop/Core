# Phase 06 Current Orchestration Runtime

This diagram documents implemented paths. Dagster persistence is local to the shared Compose
volume; independent DAG nodes run in bounded subprocesses on the worker host. An isolated scheduled
run verified the scheduler function, Redis dispatch, host worker, and Dagster execution. Full
API/Beat/Compose acceptance, multi-host execution, and recovery-path acceptance remain unverified.

```mermaid
flowchart TD
    A[Authorized manual, cron, event, webhook, replay or backfill trigger] --> B[Resolve published pipeline version]
    OCC[PostgreSQL schedule occurrence] --> B
    BEAT[Celery Beat polling task] --> OCC
    BEAT --> RECOVER[Scheduler stale-run recovery]
    B --> C[Validate DAG and workspace resources]
    C -->|Invalid| D[Return validation conflict]
    C -->|Valid| E[Commit idempotent Core run in PostgreSQL]
    E --> F[Dispatch Celery task using run UUID]
    F -->|Broker failure| G[Persist failed submission]
    F -->|Accepted| H[Celery worker]
    H --> I[Compile trusted definition to Dagster graph]
    I --> J[Dagster multiprocess executor bounded by task limit]
    J --> DS[(Persistent local Dagster run/event/artifact storage)]
    J --> K{Task type}
    K -->|control.start / end / join| L[Complete control op]
    K -->|control.fail| R[Fail run explicitly]
    K -->|source.test_connection| SRC_TEST[Existing connector test]
    K -->|source.discover_schema| DISCOVERY[Connector discovery and schema persistence]
    K -->|source.extract| M[Existing ingestion runtime]
    M --> N[Raw object and ingestion manifest]
    K -->|storage.verify_manifest| O[Workspace and checksum verification]
    K -->|event.emit| EVENT[Transactional outbox event]
    L --> P[Persist task and attempt state]
    R --> P
    SRC_TEST --> P
    DISCOVERY --> P
    N --> P
    O --> P
    EVENT --> P
    P --> Q[Core run API and dashboard]
    RECOVER --> DS
    DS --> RECOVER
    RECOVER --> E
```
