# Phase 06: Pipeline Orchestration

## Status

**Completed for the original single-host execution scope; distributed mode is implemented and locally probed, with physical multi-host acceptance open.** The isolated HTTP API, Compose Beat,
Redis, Compose worker, PostgreSQL and persistent local Dagster storage passed live acceptance for
manual and scheduled execution, recovery, triggers, backfills, cron policies, and cooperative
cancellation. The original mode remains bounded multiprocessing on one worker host. See
[ADR-027](../architecture/decisions/ADR-027-phase-06-distributed-dagster.md) for the new opt-in
distributed path and its verification limits.

## Integration model

See [ADR-020](../architecture/decisions/ADR-020-phase-06-orchestration-integration.md) for the
ownership boundary and why connector extraction is not separately queued. PostgreSQL is the source
of truth for Core run/task state. Celery dispatches a run to a worker; Dagster compiles and executes
the trusted DAG using a bounded multiprocess executor. Independent nodes run in subprocesses on the
same worker host, while DAG dependencies and outputs are managed by Dagster. The worker calls the
Phase 05 ingestion runtime for source extraction. The existing raw-object store remains responsible
for extracted bytes.

The worker and scheduler share a persistent local Dagster home on the `dagster-data` Docker volume.
Dagster's default local instance stores run/event metadata and inter-process artifacts there; the
Core UUID is the Dagster run ID. Subprocesses reconstruct the job from the immutable Core pipeline
version identified by that UUID; only the run UUID is carried in Dagster's code origin. Completion
checks the persisted Dagster terminal status, and stale-run recovery reconciles persisted Dagster
status against Core task state. This is single-host local storage, not PostgreSQL-backed Dagster
storage or multi-host execution.

The configured `ORCHESTRATION_MAX_PARALLEL_TASKS` bounds concurrent Dagster subprocesses.
Independent-operation overlap, the concurrency cap, default op config reconstruction, and output
handoff have regression coverage. This is process-level parallelism on one host, not a Dagster
multi-host run launcher. Celery worker concurrency separately allows pipeline runs to occupy
different worker slots. Core cron schedules use the durable scheduler described below; Dagster run
launchers, code locations, native schedules, and sensors are not configured.

## Implemented surface area

- Directed-acyclic graph validation: node/edge integrity, uniqueness, cycle checks, graph size
  bounds, task availability, and stable topological ordering.
- Trusted Dagster compilation without Python or shell code generation. Unsafe operation-name
  collisions are rejected.
- Available task handlers: `control.start`, `control.end`, `control.join`, `control.fail`,
  `control.condition`, `source.test_connection`, `source.discover_schema`, `source.extract`, `event.emit`,
  `storage.verify_manifest`, `storage.verify_checksum`, and `storage.inspect_object`. Source
  operations reuse the existing connector SDK and schema persistence; extraction uses the existing
  ingestion engine; storage operations verify workspace ownership, object containment, existence,
  and SHA-256 before returning safe object metadata.
- `event.emit` writes a bounded, credential-checked event to the existing PostgreSQL outbox in the
  same transaction as task success. The outbox publisher and subscription engine are implemented;
  end-to-end broker-triggered runs were verified through Compose Beat, Redis, and the worker.
- Unsupported transformation, quality, embedding, vector, and RAG task types remain unavailable.
- Conditional execution supports scalar output comparisons (`equals`, `not_equals`, numeric/string
  ordering, `contains`, presence/absence) with explicit `true`/`false` edge branches. Unselected
  branches and their downstream dependents are durably marked skipped; `control.join` and
  `control.end` continue when at least one upstream branch completed. Conditions on failed task
  status and continue-on-failure behavior are not supported.
- Pipeline validation and publishing; published versions are immutable, and a draft can be prepared
  without changing which published version new runs use.
- Pipeline pause/resume, archive/restore, duplication as a new draft, and restoration of an older
  immutable version as a new draft. Pausing prevents new runs while active runs may finish; archiving
  disables schedules and skips unsubmitted occurrences; restoring leaves schedules disabled.
- Version comparison reports changed definition paths without modifying either immutable version.
- A terminal run can be replayed with its exact immutable version and saved parameters, under a new
  idempotency key. Replay requires the pipeline to be published and revalidates current resources.
- Workspace-scoped, idempotent manual submission. Runs are durably inserted before asynchronous
  dispatch; queue submission errors mark the persisted run failed.
- Durable cron schedules with IANA timezones, a five-minute minimum interval, start/end windows,
  skip/latest/bounded-catch-up misfire policies, allow/queue/skip/cooperative-cancel overlap
  policies, unique UTC occurrences, and occurrence history. PostgreSQL schedule rows are claimed
  with row locks; Celery Beat is only a periodic poller. Docker Compose starts it as a separate
  singleton service.
- Run cancellation requests, task and attempt state, and task-attempt history surfaced in run
  details. Cancellation is cooperative; a currently running connector call may finish first.
- Dashboard validation, publish, run, cancel, and task-attempt history controls use existing
  workspace authorization and centralized notifications.
- The visual pipeline builder configures scalar conditions and labels outgoing edges as true/false
  branches; API validation remains authoritative.
- The authenticated pipeline details page now includes a visual graph editor for supported task types. It saves a new version through the existing API; server validation and publication remain explicit. See the [live dashboard report](PHASE_04_LIVE_VISUAL_PARITY_REPORT.md).

## End-to-end operational capabilities verified

- Webhook and event-subscription trigger configuration, with durable event-subscription run
  submission and idempotency, exercised through the API and Compose services.
- Durable outbox publishing through Celery Beat and a recoverable worker task.
- Durable delay, processing and quality task execution with bounded task contracts.
- Configurable run timeout and task retry attempts, attempt history and retry backoff.
- Durable run/task logs, run metrics, dead-letter records and dead-letter retry.
- Backfill submission for schedule occurrence ranges with bounded catch-up.
- Scheduler recovery for stale queued/running runs.
- Persisted Dagster job/run metadata in Core run records; completion and stale-run recovery read
  the Dagster instance status before reconciling Core state.
- Reconstructable Dagster jobs execute independent DAG ops in subprocesses, bounded by
  `ORCHESTRATION_MAX_PARALLEL_TASKS`; the Core run UUID remains the persisted Dagster run ID.
- Worker concurrency, low queue prefetch, scheduler singleton configuration and direct non-root
  container executables.

## Live acceptance evidence

On 2026-12-08, an isolated disposable Compose project exercised the HTTP API, PostgreSQL, Redis,
Compose Beat, the Compose Celery worker, and the shared persistent Dagster home. Existing
`data-platform` services and volumes were not used or changed.

- Manual API submission `1d59ab73-2626-4a18-b88b-eea8572aff8d` completed successfully with four
  succeeded tasks and attempts. Scheduled API/Beat/Redis/worker run
  `3b83ddcc-29e2-47a9-a737-2ae4d453d7ed` completed successfully and its occurrence was persisted
  as succeeded. Core metrics, task/attempt state, occurrence state and persisted Dagster `SUCCESS`
  were checked. Successful control-only runs emitted no Core task logs; error and cancellation
  probes did persist logs.
- Retry exhaustion run `fe850ee6-9b24-4629-b42f-5627ef85960c` failed after retry attempts and
  created a pending dead letter. Retrying it as
  `a0e34fa0-4f89-464f-8b21-4013e5c3b256` failed again and left the dead letter pending with the
  incremented retry count. Timeout run `b6114fe2-f187-49ec-9013-711787ced4e3` became
  `timed_out` with one pending dead letter and no duplicate-key race.
- Active cancellation run `f0144b06-e4a2-43a5-81b6-9ff51c6c0119` finalized its active and
  downstream tasks and attempts as `cancelled`, persisted Dagster `CANCELED`, emitted a Core
  cancellation log, and created no dead letter. The Celery task completed normally.
- Event producer `d7541dbc-7607-4683-8343-e8610921eaff` published its outbox event and its
  subscription-triggered run `6abd29c6-88ee-4173-ac0c-943610eb1ab1` succeeded. The signed webhook
  was accepted through the API, an identical replay was idempotent, and subscribed run
  `a7225210-f06a-4caa-82cc-c0ace407c838` succeeded.
- Backfill `e27b0da3-3612-5371-82a9-2e71fb83a66f` returned three requested and dispatched runs;
  all three persisted backfill runs reached `succeeded`, and repeating the request returned the
  same deterministic backfill ID.
- Compose Beat exercised misfire `skip`, `latest`, and bounded `catch_up` policies. The first
  policy skipped all four due occurrences, `latest` dispatched only the newest of four, and
  `catch_up` dispatched the latest two and skipped the older two. Live overlap probes verified
  `skip` (second occurrence skipped), `allow` (both runs succeeded concurrently), `queue` (second
  run started after the first), and `cancel_previous` (first run cancelled, queued second run
  succeeded). A `America/Los_Angeles` 09:00 schedule resolved to 17:00 UTC in winter; a future
  `start_at` produced no early occurrence, and an end-window schedule dispatched its in-window
  occurrence and disabled itself before the next one.
- Stale queued recovery dispatched run `07140ccf-8246-4c6f-81d1-e1993e7e9e8c` through Compose
  Beat/Redis/worker and it succeeded. Stale Core runs were reconciled against persisted Dagster
  `SUCCESS` (`1d59ab73-2626-4a18-b88b-eea8572aff8d`) and `FAILURE`
  (`fe850ee6-9b24-4629-b42f-5627ef85960c`). A stale run with no Dagster record
  (`28bb8191-2c3e-4d19-9c5f-72c1fa570a37`) was marked timed out with `NOT_FOUND` metadata and a
  pending dead letter. These states were intentionally aged in the disposable database to exercise
  recovery.
- Dagster run/event/artifact state persisted on its shared local volume across worker processes.
  This is not PostgreSQL-backed Dagster storage and does not provide multi-host execution.
- After rebuilding all three runtime images, the final HTTP acceptance suite passed against the
  isolated API, Beat, Redis, and Compose worker. Manual run
  `389e8fb3-7701-491e-90b9-e6fe892f1d59` succeeded with four of four tasks and persisted metrics;
  scheduled run `d242ef54-b746-485b-ab6f-b7be45fce0fe` and its occurrence both persisted as
  succeeded. Core and Dagster both reported `SUCCESS` for manual, scheduled,
  event-subscription-triggered (`c006ce67-a3b8-4f89-821d-21c4f63117e1`), and webhook-triggered
  (`d5783410-bf09-4b34-91dd-f4ad4e7f1dc6`) runs. The webhook replay was idempotent. Backfill
  `6aade236-c61b-5d8c-a36d-09667b64e012` dispatched two of two runs and replayed idempotently;
  retry exhaustion created a dead letter, and timeout reconciliation persisted `timed_out` with
  one dead letter. The acceptance project used a generated, test-only encryption key; no secret
  was added to the repository.
- The isolated Phase 06 project intentionally omitted MinIO and Qdrant. PostgreSQL and Redis were
  healthy and orchestration acceptance passed, but `/health/ready` correctly returned `503 degraded`
  for those unavailable non-Phase-06 dependencies; this is not a full-platform readiness claim.

## Verification

- Complete non-integration Python backend/unit suite: `uv run pytest --no-cov apps/api/tests
  packages/shared/tests tests/unit` passed 195 tests. The active-task cancellation regression is
  included. Dagster emits one upstream Pydantic deprecation warning.
- Repository `uv run ruff check .` and `uv run pyright` passed; Pyright reported zero diagnostics.
  Formatting passed for all changed Python files. Repository-wide `ruff format --check .` still
  flags the unrelated pre-existing `tests/integration/test_raw_s3_store.py`; it was not changed.
- `docker compose config --quiet` passed. The isolated API, worker, and scheduler images were
  rebuilt and restarted from the final source. The HTTP liveness check and final live acceptance
  passed; the worker used `NullPool` to prevent asyncpg connections crossing task event loops, and
  no cross-loop error appeared in the live worker logs.
- At the time of the 2026-12-08 isolated run, this workspace lacked Git metadata. A baseline
  worktree was restored later; `git status`, `git log`, and `git diff --check` work on 2026-12-09.

## Operations for the verified execution slice

Start the existing infrastructure using the repository's normal development setup, apply Alembic
migrations, and run a Celery worker plus the singleton Beat dispatcher (`make worker` and
`make scheduler`, or the Compose `full` profile). The host targets default `DAGSTER_HOME` to
`~/.local/share/core/dagster`; Compose uses the persistent named volume. Phase 06's accepted
execution model is single-host bounded multiprocessing. Do not treat the isolated acceptance
project's test-only credentials, database, or schedules as production configuration.

## Opt-in distributed execution (2026-12-09)

The owner expanded Phase 06 to include a multi-host design. `ORCHESTRATION_EXECUTION_MODE` now
selects the original `single_host` mode or a `distributed` mode. The distributed path uses
`dagster-celery==0.27.16` to submit individual DAG steps to the `dagster` Redis queue. Dedicated
step workers reconstruct the trusted job definition. `dagster-postgres==0.27.16` stores Dagster
run and event metadata in a separate database on the existing PostgreSQL service. The Core and
Dagster databases must stay separate because their Alembic histories collide.

`CoreS3JsonIOManager` writes JSON-compatible, size-limited step outputs to the configured
`DAGSTER_S3_BUCKET`; readers verify the stored checksum and reject oversized or malformed
objects. This bucket must be private, shared across workers, and have an owner-approved lifecycle
and backup policy. `RAW_STORAGE_BACKEND=s3` is required so Core task paths do not depend on a
host-local raw volume. No output bucket lifecycle or production encryption policy is configured
by this local override.

For local use, run `bash scripts/prepare-dagster-db.sh` to create `DAGSTER_POSTGRES_DB` (default
`data_platform_dagster`) idempotently in the existing PostgreSQL service, and create a separate
private `DAGSTER_S3_BUCKET`. Then provide the bucket name
and run `docker compose -f docker-compose.yml -f docker-compose.distributed.yml --profile full
--profile distributed up -d`. The override replaces worker/scheduler instance configuration and
adds a separate Dagster step worker. It does not migrate existing runs or delete the original
`dagster-data` volume. Existing single-host runs should finish before switching modes.

For a remote production PostgreSQL service, set `DAGSTER_POSTGRES_URL` through a secret manager,
URL-encode its credentials, match `DAGSTER_POSTGRES_DB`, and include a secure `sslmode` query value.
Set `DAGSTER_POSTGRES_SSLMODE` to the same secure mode so Core's startup validation agrees. The
entrypoint refuses the Core database and insecure production TLS modes. Production network and
certificate trust remain deployment acceptance gates.

Local live checks passed on 2026-12-09:

- A one-off Dagster worker registered `execute_plan`, `execute_job`, and `resume_job`; the instance
  reported `PostgresRunStorage` and `PostgresEventLogStorage` in `data_platform_dagster`.
- An S3 handoff probe wrote and loaded a bounded JSON output through MinIO, then rejected a
  deliberately corrupted checksum.
- A two-step job (`be62b4e6-8ebb-4873-ad1f-f6389ed07d7d`) executed in a separate Celery worker
  container, passed its first output through MinIO, and persisted Dagster `SUCCESS`.
- The final PostgreSQL URL entrypoint repeated that remote-step probe as run
  `317be352-d56c-48fd-a605-8d0f5a14082a`; the separate database and TLS mode remained valid.
- The final entrypoint rejected `APP_ENV=production` with `DAGSTER_POSTGRES_SSLMODE=prefer` with a
  nonzero exit, while its local development configuration exited successfully.
- The strict in-network `make test-integration` suite passed 8/8, including the new Dagster S3
  handoff test.
- The local database bootstrap script passed an idempotent rerun against the existing separate
  database and rejected a request to use the Core database.
- `uv run pytest --no-cov packages/shared/tests/test_config.py apps/api/tests/test_dagster_adapter.py`
  passed 20 tests; Ruff and Pyright passed after the distributed changes.

Physical hosts, an HTTP API run under the override, worker loss and retry, cancellation, stale
recovery, concurrent runs, object retention, and backup/restore have not been verified. Those
checks remain required before a production multi-host claim.
