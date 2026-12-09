# Database schema

Phase 02 uses PostgreSQL with UUID primary keys and timezone-aware timestamps.

## Core groups

- Identity: `users`, `workspaces`, `workspace_memberships`.
- Connector metadata: `connectors`, `credentials`, `data_sources`.
- Pipelines: `pipelines`, `pipeline_versions`, `pipeline_schedules`, `pipeline_runs`, `pipeline_tasks`, `checkpoints`.
- Data metadata: `datasets`, `dataset_versions`.
- Operations: `audit_logs`, `outbox_events`.

All tenant-owned tables include `workspace_id` where applicable. Credentials store external secret references only. Pipeline versions are immutable and configuration hashes are deterministic. Audit and outbox records use append-only or durable statuses respectively.

## Connector ingestion (Phase 05)

- `source_streams` tracks selected streams and their cursor/primary-key metadata per workspace data
  source.
- `schema_versions` stores discovered schema fingerprints; `schema_change_events` records changes.
- `ingestion_runs` and `ingestion_batches` track sync lifecycle, errors, counts and idempotent
  payload batches. At most one queued/running non-webhook run is allowed per source.
- `checkpoints` is reused from Phase 02 and updated in the same transaction as each persisted batch.
- `raw_object_manifests` tracks checksum-verified objects in the configured local raw store;
  `webhook_receipts` records signed, idempotent inbound events.

The Phase 05 tables reference workspace and source ownership with database foreign keys. Raw-object
files are stored beneath `RAW_STORAGE_PATH`; deployments are responsible for persistent private
filesystem configuration and backup/retention policy.
