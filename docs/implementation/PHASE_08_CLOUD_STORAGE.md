# Phase 08: Cloud Storage

- Objective: Add data lake storage management.
- Scope: Bronze/Silver/Gold boundaries, lifecycle and object metadata.
- Dependencies: Phase 05 ingestion, Phase 06 orchestration and Phase 07 processing.
- Architecture references: ADR-006, ADR-023 and flowchart 48.
- Status: **IN_PROGRESS; completion locked.**

## Verified implementation slice

- New ingestion batches receive server-built `workspaces/{workspace_id}/bronze/{source_id}/{run_id}/{sha256}.json` keys. Existing Phase 05 keys remain in their manifests.
- The existing raw-object interface can select local or S3 storage through backend-only `RAW_STORAGE_BACKEND`; local remains the default. The S3 adapter uses a bounded thread pool, writes the object, streams it back, and checks SHA-256 before the existing batch/checkpoint transaction can commit.
- Pipeline raw-manifest checks select the backend recorded in each manifest and reject cross-workspace manifest IDs. A failed Bronze write has a focused regression test proving no checkpoint commit.
- Compose declares a shared persistent raw-data volume for API and worker with a non-root writable path. The API image build and cross-container write/read check pass.
- Storage metadata, direct uploads capped at 5 MiB, multipart upload routes, authenticated small and chunked downloads, quotas, retention, Core-level legal holds, reconciliation, exports and Gold publication are implemented. Silver processing writes Parquet and quarantine JSON, and committed dataset versions carry publication-state and integrity metadata.
- Focused storage and processing tests pass. The latest full host Python run reports 173 passed and seven host-infrastructure skips. Seven real in-network integration tests pass: PostgreSQL, MySQL, MongoDB, Redis, Qdrant, authenticated MinIO operations, and the S3 raw-store roundtrip.
- MinIO runs from the pinned official source build as UID 10001. Its existing named volume was retained and backed up before replacing the RustFS container that had been running under the `minio` service name.
- Workspace storage connection metadata, encrypted credential references, scoped CRUD/test API routes, and bounded provider operations are implemented. Local MinIO probe passes; AWS S3 and R2 still need authorized live resources. The metadata, permission, index and publication-state migrations are applied, and Alembic reports no drift.
- The dashboard Cloud storage route provides real usage and object metadata views, connection list/create/test operations, and scoped credential creation against the API, with permission-aware loading/error states and central notification toasts. Typecheck, lint, production build, and 71 frontend tests pass; the rebuilt local dashboard serves the route over localhost with HTTP 200.

## Blocking gaps

The full scope and acceptance criteria are in the Phase 08 brief. Authorized AWS/R2 live testing, complete connection rotation/migration, full browser upload/multipart and download workflows, provider-level object locking, full backup/restore, provider inventory reconciliation, performance benchmarks and visual/E2E evidence remain open. Local MinIO stays on the internal Compose network; the dashboard uses authenticated API downloads because an internal MinIO signed URL is not browser-reachable. The Phase 07 processing implementation is integrated with Silver Parquet, quarantine and Gold publication paths, but external/provider end-to-end acceptance remains deployment-gated.

The [storage audit](../storage/STORAGE_ARCHITECTURE_AUDIT.md) and [completion report](PHASE_08_COMPLETION_REPORT.md) record the evidence and remaining work. No existing objects or persistent volumes were moved or deleted.
