# ADR-020: Phase 06 Orchestration Integration

- Status: Accepted; Phase 06 is complete for the declared single-host scope. Multi-host execution is
  explicitly out of scope.
- Context: Core already owns workspace-scoped pipeline definitions, versions, runs, tasks, ingestion,
  checkpoints, and Celery dispatch. The execution boundary must not introduce a second scheduler or
  have Celery and Dagster independently retry connector work.
- Decision:
  - Compile validated Core DAG definitions into trusted Dagster graph/op definitions. Definitions
    contain data only; no user-supplied code is evaluated or generated.
  - Persist pipeline/run/task/attempt state and idempotency mappings in Core PostgreSQL. The
    idempotency key and Core run UUID are durable; the UUID is also used as the Celery task ID.
  - Use Celery to dispatch manual and scheduled runs to a worker. The worker executes a
    reconstructable Dagster job with the multiprocess executor, bounded by
    `ORCHESTRATION_MAX_PARALLEL_TASKS`; Dagster is not separately retrying work. Each subprocess
    resolves the immutable pipeline version from Core PostgreSQL using the Core run UUID, rather
    than receiving pipeline config or credentials in its code origin.
  - Configure a persistent Dagster home shared by the Compose worker and scheduler. Dagster's
    default local run/event/artifact storage uses the `dagster-data` named volume; it is single-host
    storage and is not PostgreSQL-backed.
  - Keep cron definitions, next-run timestamps, and unique schedule occurrences in PostgreSQL.
    A singleton Celery Beat service only emits a 30-second polling task; the polling worker claims
    schedules with row locks and `SKIP LOCKED`, applies configured misfire/overlap behavior, then
    dispatches runs through the same Celery task boundary.
  - Execute `source.extract` through the existing ingestion runtime within that task. Do not enqueue
    another Celery ingestion task, which would create two retry owners.
  - Store extracted data in the existing raw-object store and pass manifest identifiers between
    graph nodes; keep execution metadata in PostgreSQL.
- Ownership in this slice: PostgreSQL owns authoritative Core execution and schedule state;
  Celery/Redis carries dispatch; the Beat process only provides a periodic wake-up; Dagster
  coordinates dependencies and runs independent nodes in subprocesses on one worker host; ingestion
  owns connector extraction and checkpoints; the raw-object store owns extracted bytes.
- Consequences: Core owns the durable run, task, attempt, metric, log, DLQ, schedule, occurrence,
 event-subscription and backfill state. The Core UUID is the Dagster run ID; persisted Dagster
 terminal status is read at completion and during stale-run recovery. Core scheduled run
 submission uses durable tables and does not depend on Dagster-native schedules. Celery/Redis
 availability is handled through queue failure state, stale-run recovery and explicit dead letters.
 Multi-process node execution has regression coverage. Isolated API/Beat/Redis/worker acceptance
 verified manual and scheduled runs, recovery, triggers, backfills, cron policies, and cancellation.
 Dagster remains local shared storage and single-host execution; multi-host Dagster is not provided.
- Alternatives rejected: Running the pipeline in the HTTP request; using Celery as a second DAG
  scheduler; dispatching connector extraction to Celery independently from Dagster; executing
  arbitrary user-provided code.
