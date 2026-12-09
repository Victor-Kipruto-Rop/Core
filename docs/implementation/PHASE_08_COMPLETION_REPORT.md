# Phase 08 completion report: IN_PROGRESS

## Decision

Phase 08 is **not complete**. The Bronze ingestion, local MinIO, workspace connection metadata, and small file transfer slices are implemented, but mandatory storage lifecycle capabilities remain open. The capability statuses below use the Phase 08 brief's status labels.

On 2026-12-09, storage connection updates gained a `credentials.use` check before attaching a
workspace credential. They also reject changing bucket, endpoint, region, or prefix when active
objects or dataset versions already reference the connection. Concurrent reference-creation races
still need an isolated transaction test. Five focused cases passed for permission denial, default selection,
and the referenced-object guard. The strict local Compose integration suite passed 8/8, including the new Dagster S3
handoff check; this does not verify AWS/R2 rotation, migration, rollback, or old-object readability.

## Initial audit and architecture

The [storage audit](../storage/STORAGE_ARCHITECTURE_AUDIT.md) records the initial local raw store, PostgreSQL manifests and checkpoints, dataset metadata, and processing integration risks. [ADR-023](../architecture/decisions/ADR-023-phase-08-raw-storage-seam.md) and [flowchart 48](../../flowcharts/48-phase08-bronze-storage.md) document the Bronze write order. [ADR-024](../architecture/decisions/ADR-024-phase-08-storage-connections.md) and [flowchart 49](../../flowcharts/49-phase08-storage-connection.md) document workspace connection metadata and probing.

## Implemented files and integration

- `apps/api/src/platform_api/storage/keys.py`: server-built workspace Bronze keys with UUIDs and a validated lowercase SHA-256 segment.
- `apps/api/src/platform_api/connectors/storage.py`: existing local store plus a backend-selectable S3 raw adapter; the latter runs boto3 calls in a four-worker pool, streams written bytes back, and hashes them before reporting success.
- `apps/api/src/platform_api/connectors/runtime.py`: Phase 05 ingestion uses the new key and chosen destination while keeping raw write → PostgreSQL manifest/batch/checkpoint ordering.
- `apps/api/src/platform_api/storage/manifests.py` and `apps/api/src/platform_api/orchestration/executor.py`: Phase 06 pipeline manifest verification enforces workspace ownership and reads the backend stored on each manifest.
- `packages/shared/src/platform_shared/config.py`, `.env.example`, `docker-compose.yml`, `apps/api/Dockerfile`: default-local backend selector, configurable Compose S3 endpoint, shared `raw-data` volume, and non-root mount path for API and worker.
- `infrastructure/minio/Dockerfile`: pinned official MinIO source build with exact commit verification and non-root runtime. Compose uses this local image, with the existing `minio-data` volume and localhost-only ports retained. The binary reports the pinned commit and runs healthy as UID 10001.
- [Cloud test resource template](../storage/CLOUD_TEST_RESOURCE_TEMPLATE.md): isolated AWS S3 and Cloudflare R2 resource contract, with no real credentials recorded.
- `apps/api/src/platform_api/storage/providers.py` and `api/v1/endpoints/storage.py`: validated MinIO/AWS S3/R2 connection settings, bounded existing-bucket probe, workspace-scoped list/create/get/test routes, and encrypted credential references. Cloud provider operation compatibility remains unverified.
- `migrations/versions/b8e3f1a2c4d5_phase_08_storage_metadata.py`, `c9d8e7f6a5b4_phase_08_storage_permissions.py`, `d0e1f2a3b4c5_phase_08_storage_indexes.py`, and `f2a3b4c5d6e7_phase_08_storage_legal_holds.py`: storage metadata tables, RBAC grants, indexes, and a privileged object-hold table. No stored object payload was migrated.
- `apps/dashboard/src/features/storage/storage-page.tsx`, the `/w/[workspaceSlug]/storage` route, navigation, and central API client: a real API-backed usage summary, object metadata list, connection list/create/test workflow, and encrypted credential creation form with scoped permission checks and accessible states.
- Focused tests cover key safety, local and S3 integrity, workspace manifest checks, and checkpoint behavior on a failed object write.

Existing raw manifests continue to identify legacy local keys. No object or volume was migrated.

## 2026-12-08 expanded implementation slice

On 2026-12-09, storage reconciliation gained provider head/checksum verification:
a reconciliation run now reports metadata integrity plus provider availability or
integrity discrepancies. Retention execution gained a dry-run-by-default endpoint
that excludes active legal holds and dataset-referenced objects; non-dry-run
deletion also verifies workspace writable state and provider result. The dashboard
direct-upload form gained an explicit abort/cancel control backed by `AbortSignal`.
These are implementation improvements, not claims of live AWS/R2 or provider-WORM
acceptance.

The storage metadata migration and permission migration are installed and no
model/migration drift is detected. Storage connection update, default selection,
workspace object metadata, direct uploads, multipart sessions, secure download
URLs, safe deletion, quota reservations, retention preview/activation,
reconciliation runs, JSONL/CSV/Parquet exports and Gold publication routes are
implemented. Processing writes valid Silver Parquet and quarantined JSON, creates
an immutable dataset-version publication state, and records quarantine rows.
The storage dashboard consumes the real overview, connection and object APIs. It also offers direct upload into Bronze, documents or artifacts (server-capped at 5 MiB), authenticated bounded download for files up to 5 MiB, and an authenticated chunked stream for larger registered objects. Multipart routes remain the large-upload path. [ADR-025](../architecture/decisions/ADR-025-phase-08-private-small-downloads.md) and [flowchart 50](../../flowcharts/50-phase08-private-download.md) record the private download paths.

Live local MinIO and S3 raw operations pass the isolated Compose integration
suite. AWS S3 and Cloudflare R2 remain deployment-owned external verification
blockers. Backup restoration and complete provider migration have not been
exercised.

## Capability verification matrix

| Capability | Backend | Frontend | Integration | Security | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Server-built Bronze keys | Implemented | n/a | Ingestion wired | Digest and opaque IDs checked | Focused pass | VERIFIED locally |
| Local raw persistence | Existing | n/a | Ingestion wired | Private files and containment | Focused pass | VERIFIED locally |
| S3 raw write and readback | Implemented | n/a | Ingestion wired; live MinIO adapter roundtrip passed | Checksum and backend-only credentials | Unit and live pass | VERIFIED locally |
| Backend-aware manifest verification | Implemented | n/a | Pipeline verifier wired | Workspace ownership checked | Focused pass | VERIFIED locally |
| MinIO live integration | Pinned official source build | n/a | Healthy local internal service | Non-root UID 10001; internal network | Authenticated object test passed | VERIFIED locally |
| AWS S3 and Cloudflare R2 | Validated connection settings and S3-compatible object functions | Connection form | Authorized resources absent | Provider-specific policies need live validation | Local contract only | BLOCKED |
| Provider connections and BYOS | Workspace connection metadata and bucket test | Connection list/create/test page | Local MinIO probe passed; cloud blocked | Encrypted credential references and scoped RBAC | Focused backend and form tests pass | IN_PROGRESS |
| Bronze source preservation and manifests | Existing JSON batches | Existing source UI | Partial | Workspace scope | Partial | IN_PROGRESS |
| Silver, Gold and quarantine publication | Existing Phase 07 processing code | Dataset metadata UI only | Phase 08 object-store publication path unverified | Cross-backend publication protocol missing | Partial | IN_PROGRESS |
| Immutable dataset versions and manifests | Numbered publication-state rows; Silver writes and verifies a local manifest; Gold writes and reads back a provider manifest before commit | Version list only | Silver manifest and Parquet checksum have a focused real-store test; Gold manifest has success/corruption tests; full publication flow remains open | Committed-row immutability is not enforced end to end | Partial | IN_PROGRESS |
| Uploads, multipart and secure downloads | Direct/multipart routes, bounded small download and chunked stream | Small upload and both download controls; dedicated queue pending | Live MinIO provider test passes; end-to-end browser and multipart workflows pending | Workspace check and digest/metadata verification; interruption test missing | Focused backend pass | IN_PROGRESS |
| Parquet, partitioning, preview and exports | Silver, Gold and JSONL/CSV/Parquet export routes present | Object and dataset views | Live publication workflows pending | Publication states and workspace scope checked | Focused backend pass | IN_PROGRESS |
| Quotas, retention and legal holds | Quota reservations, retention preview/activation and object-hold routes | Storage usage and privileged hold management | Live concurrent quota/hold race test pending | Core delete guard and audit; provider WORM not configured | Focused backend pass | IN_PROGRESS |
| Reconciliation, migration and backup/restore | Reconciliation and migration metadata foundation present | Reconciliation API | No restore test | Migration and backup controls incomplete | Focused backend pass | IN_PROGRESS |
| Monitoring, audit and storage dashboard | Usage and health metadata with audit events | Storage overview, connections, objects, transfers and hold management | Real API response; live provider probe | Audit and permission coverage | 73 frontend tests and build pass | IN_PROGRESS |

## Verification evidence

- Focused storage tests: 11 passed; failed-write/checkpoint test: 1 passed.
- Final broad in-network Python regression suite: 179 tests passed. Its coverage gate fails at 54.39% against the required 70%. Host-only execution stalls in the existing connector DNS test under the restricted host environment.
- `make test-integration`: 7 real in-network checks passed after the local API/dashboard refresh (PostgreSQL, MySQL, MongoDB, Redis, Qdrant, authenticated MinIO object operations, and the Phase 08 S3 adapter roundtrip). The integration runner includes all workspace Python package roots in its import path.
- Phase 08 connection/provider focused tests: 27 passed; the bucket probe also passed against an isolated live MinIO bucket. Broader backend regression: 173 passed in host mode. `alembic upgrade head` applied metadata, permission, index and publication-state migrations and `alembic check` found no new operations.
- The refreshed local API is healthy and its OpenAPI map includes 20 storage paths, including authenticated small-content and stream routes. Unauthenticated requests to both return 401. The refreshed dashboard serves `/w/development/storage` with HTTP 200. Dashboard typecheck, lint, production image build, and 72 frontend tests pass. The expanded object/upload/export endpoints still need end-to-end browser workflow tests.
- The later slice adds small-file upload and authenticated content/stream download UI/API. Nine focused upload/download tests pass, including rejection of direct Silver/Gold publication, rejection of internal MinIO signed URLs, the 5 MiB direct-upload cap, workspace key checks, and checksum verification for private downloads. Targeted backend Ruff and Pyright pass. A focused pytest run with the repository's default coverage settings exits nonzero because this subset cannot reach the repository-wide 70% gate.
- MinIO was recreated without deleting its volume. Docker's internal-only network does not expose the declared localhost port. Automatic approval review rejected joining MinIO to the frontend network because that would broaden access. Authenticated small-file and streamed routes keep browser downloads behind the existing session proxy; end-to-end stream verification remains open.
- [ADR-026](../architecture/decisions/ADR-026-phase-08-legal-holds.md) and [flowchart 51](../../flowcharts/51-phase08-legal-hold.md) record Core-level legal holds. The additive migration is applied and Alembic reports no new upgrade operations. A live database query confirms only owner/admin roles received `storage.holds.manage`; the delete path locks the object row and rejects any active hold. Five focused hold tests and the hold-management dashboard test pass. The full dashboard suite passes 73 tests. The refreshed API serves 22 storage paths, including hold management; unauthenticated hold requests return 401 and the refreshed storage page returns 200. Provider object lock, account deletion integration, and concurrent live hold/delete tests remain open.
- The API and worker images both read the same new `raw-data` volume as non-root. An isolated probe file was removed afterward. The existing `minio-data` volume was backed up read-only to a private local archive before changing its service image; no persistent volume was deleted.
- The isolated live S3 adapter test created its own bucket, wrote and checked an object, tested a mismatched checksum, streamed a valid object, rejected a wrong stream digest, then deleted only its test object and bucket. `make test-integration` passes 7/7 after this addition.
- Targeted Ruff, Ruff format, Pyright, dashboard ESLint, typecheck and Prettier checks pass. Repository-wide Ruff previously found an unrelated import-order error in `packages/shared/tests/test_logging.py`; repository-wide Pyright previously reported 72 errors across other modules. `docker compose config --quiet` passes. A broad host pytest run stalled in a pre-existing REST connector test that calls loopback DNS from the restricted host; the final broader suite passes inside Compose with 179 tests and 3 warnings. With coverage enabled it exits nonzero at 54.39% against the 70% gate.
- No storage performance benchmark, end-to-end browser workflow, screenshot, AWS/R2 test, or backup restoration has been completed.
- A later local correction stores the Silver Parquet object's SHA-256 on its dataset version, writes a Silver/quarantine manifest object, and verifies that manifest before the database commit. A focused Compose test reads the Parquet and manifest objects; the processing and storage focused set passes 14/14. The private small-download route now passes its 5 MiB bound into the provider read function; nine focused upload/download tests pass.
- Gold publication now writes a workspace-scoped, content-addressed provider manifest with the parent version, object key, size, and checksum. It reads the manifest back before committing the version. Two focused tests pass for valid and corrupted readback; the latter confirms no database commit. A live Gold publication through MinIO, committed-row immutability, and cross-backend publication remain open, so this does not close the criterion. Existing Gold versions with references created before this fix require inventory before any repair.
- Dataset versions created before the Silver checksum correction may still contain the JSON output checksum while referencing a Parquet object. No existing version row was rewritten; inventory and controlled repair are required before asserting integrity for historical versions.
- The subsequent full in-network suite passes 200 tests with one dependency warning; its default command exits nonzero only because coverage is 56.82% against the unchanged 70% gate. Repository-wide Ruff, Ruff format and Pyright pass. `alembic check` reports no new upgrade operations. The API image build passed after adding a longer uv download timeout and a BuildKit package cache to recover from a transient Dagster wheel download failure. These later results supersede older counts above, but do not close the Phase 08 acceptance gaps.

## 2026-12-08 live implementation follow-up

- Live disposable TOTP/recovery sign-in passed in Chromium.
- Live password sign-in, refresh-token rotation and logout passed against Keycloak:
  password `200`, refresh `200`, logout `204`.
- Live MinIO connection test passed as `healthy`.
- Live direct MinIO upload created a workspace object and returned its SHA-256.
- Live authenticated bounded content read verified the original bytes and checksum
  for the uploaded object.
- Live pipeline run completed `succeeded` with a disposable OIDC identity after
  switching the Celery worker from prefork to threads for Dagster subprocesses.

## Blockers and required next steps

1. Provide isolated authorized AWS S3 and Cloudflare R2 resources using the [test resource template](../storage/CLOUD_TEST_RESOURCE_TEMPLATE.md) for live provider compatibility checks. No production buckets or policies will be created by ordinary tests.
2. Verify the existing Phase 07 processing implementation against Phase 08 Bronze → Silver/quarantine and authorized Gold publication contracts.
3. Complete and verify connection rotation/default selection, full object and upload workflows, interrupted streaming downloads, publication, quotas, retention execution and provider locking, reconciliation, remaining APIs, broader dashboard views, observability, backup/restore, and failure-injection evidence. Keep old keys and data accessible. The prior RustFS container's data was not migrated or restore-tested on MinIO.
4. Resolve repository-wide quality gates and the 70% Python coverage gate before considering completion.

The completion lock remains in force; no production-readiness claim is made.
