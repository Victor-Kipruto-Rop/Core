# ADR-027: Opt-in distributed Dagster execution

- Status: Accepted for local container-level verification on 2026-12-09; physical multi-host acceptance remains open.
- Supersedes: ADR-020's statement that multi-host execution is outside Phase 06. The original single-host mode remains the default.

## Context

The owner requested a multi-host design using the existing PostgreSQL service and S3-compatible storage. Dagster's local run database and filesystem IO manager cannot be shared by independent hosts. Core and Dagster also maintain separate Alembic histories, so their metadata must use separate PostgreSQL databases.

## Decision

- Select `ORCHESTRATION_EXECUTION_MODE=distributed` explicitly. The default remains `single_host`.
- Keep Core run, task, schedule, and authorization state in the existing Core PostgreSQL database. Store Dagster run and event metadata in a separate `DAGSTER_POSTGRES_DB` database on the same PostgreSQL service. The default database name is `data_platform_dagster`; create it before starting distributed workers. Never point Dagster at the Core application database.
- Keep Core's Celery run dispatcher and singleton Beat scheduler. A distinct Dagster Celery app and `dagster-step-worker` process consume only the `dagster` queue. This prevents Core dispatch tasks from being consumed as DAG steps. Core owns task retries; Dagster's Celery step retries are disabled.
- Use a private `DAGSTER_S3_BUCKET` reachable from all workers. The Core JSON IO manager writes bounded, SHA-256-verified step outputs under run-specific keys and rejects non-object values. It does not pickle Python objects. Core task outputs can still contain sensitive metadata, so bucket access, encryption, retention, and backup policy require deployment configuration.
- Mount the same read-only Dagster instance configuration into the run worker, scheduler, and step workers. Dagster telemetry is disabled so the read-only mount remains usable. Runtime code and dependency versions must match across worker hosts.
- The worker entrypoint URL-encodes database credentials and supplies `DAGSTER_POSTGRES_URL` to Dagster. An operator can provide a separate secret-manager URL. The configured Dagster database must differ from Core's, and production requires a TLS-capable PostgreSQL SSL mode.
- Use the opt-in `docker-compose.distributed.yml` as a local topology example. A physical multi-host deployment must provide network reachability and credentials for PostgreSQL, Redis, and S3, independently scale step workers, and verify cancellation and failure recovery before being accepted.
- The local `scripts/prepare-dagster-db.sh` creates the separate Dagster database if absent and refuses the Core database name. Production database provisioning remains an operator responsibility.

## Evidence and limits

On 2026-12-09, a one-off worker registered Dagster's `execute_plan`, `execute_job`, and `resume_job` tasks. The configured instance reported `PostgresRunStorage` and `PostgresEventLogStorage` in the separate development database. A two-step probe run, `317be352-d56c-48fd-a605-8d0f5a14082a`, dispatched both steps through Redis to a separate container using the final entrypoint, passed its first output through MinIO, and persisted `SUCCESS`. The strict in-network integration suite passed 8/8, including an isolated S3 handoff and checksum-corruption check.

This proves the local component path. It does not prove execution across physical hosts, production isolation, object lifecycle enforcement, failover, or an authenticated HTTP API run using the distributed override. Keep production rollout gated on those checks.
