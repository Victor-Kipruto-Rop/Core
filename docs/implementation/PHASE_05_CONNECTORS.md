# Phase 05: Connectors
- Objective: Add the universal connector boundary and first executable ingestion connectors.
- Scope: Connector SDK, REST/GraphQL, file/database, S3-compatible, RSS and webhook connectors.
- Dependencies: Phase 02 metadata APIs.
- Deliverables: Typed lifecycle/configuration contracts, capability registry, credential isolation,
  bounded previews, schema discovery, retryable extraction, checkpointed ingestion and raw storage.
- Architecture references: Flowchart 01 and 03.
- API: `/api/v1/workspaces/{workspace_id}/data-sources/{source_id}` provides test, discover,
  preview, sync, run/cancel/retry, batch, checkpoint, file-manifest and signed-webhook operations.
- Persistence: Alembic revision `4f7c2d8a19b3` adds streams, schema versions/change events,
  ingestion runs/batches, raw-object manifests and webhook receipts. Phase 02 checkpoints are reused.
- Implemented: REST, GraphQL, PostgreSQL, MySQL, MongoDB, CSV, JSON, Excel, Parquet, PDF,
  S3-compatible storage, RSS and inbound webhooks. Sync is request-driven; scheduled orchestration
  remains out of scope for Phase 06.
- Incremental capabilities are deliberately explicit: cursor-configured SQL, MongoDB, RSS and
  inbound webhooks support incremental operation. REST, GraphQL, file and S3 adapters currently
  support full refresh/pagination only.
- Google Drive uses OAuth refresh or access credentials and the Drive v3 files API. Authorized
  account verification remains externally blocked; live availability is not claimed.
- Raw objects use the configured local `RAW_STORAGE_PATH`; deployments must mount and protect that
  path as persistent private storage. The S3 connector reads source objects; it is not the raw-store
  backend.
- Security: credentials are resolved from encrypted workspace credentials, inline secrets are
  rejected, HTTP redirects/proxies are disabled, remote/private targets are checked against the
  operator allowlist, and file/object paths are constrained to configured roots.
- Testing: controlled REST and CSV fixtures, retry/error/SSRF checks, bounded pagination and offline
  migration rendering were verified. 13 focused connector tests pass; the dashboard suite has 65 passing
  tests. The configured repository coverage gate remains a separate quality-gate issue.
  Live PostgreSQL, MySQL, MongoDB and signed RustFS/S3 probes pass over the isolated Compose network.
  The S3-compatible service is now backed by the pullable `rustfs/rustfs:latest` image.
- Dashboard: connector registry capabilities control executable source selection and operation
  visibility. Workspace source views expose test, discovery, bounded preview, manual sync, run and
  batch history, cancel/retry, checkpoints, raw-object manifests and webhook run status through the
  authenticated BFF. The backend has no source-file upload route, persisted-schema read route or
  dedicated webhook-status route; the UI gives bounded configuration guidance and does not
  fabricate those controls.
- Dashboard verification: all 65 Vitest tests pass. Dashboard ESLint, TypeScript
  typecheck and production build now pass after restoring the `Building2` icon
  import in `apps/dashboard/src/components/layout/dashboard-shell.tsx`.
- Status: Implemented / externally blocked only for authorized Google Drive OAuth acceptance.
