# Phase 01–08 remaining work tracker

Audit date: 2026-12-08. This tracks work and evidence still needed for the first eight phases. It is not a completion claim. The phase reports contain historical snapshots; use the latest passing command output and linked artifacts when closing an item.

## How to use this tracker

- Check an item only after its **done when** condition is met. Record the command, result, date, and evidence link beside it or in the relevant phase report.
- `External` means authorized accounts, production configuration, or isolated cloud resources are needed. `Engineering` means repository work or verification can proceed locally. `Owner/counsel` means a product or legal decision is needed.
- Keep local infrastructure tests separate from authorized external-provider tests. Do not mark a skipped test as passed.
- Preserve persistent volumes and existing objects during ordinary verification. Resource deletion requires explicit confirmation.

## Current evidence baseline

| Check | Latest recorded result | Completion implication |
| --- | --- | --- |
| In-network Python regression | 304 passed, 7 host-infrastructure skips; coverage 57.37% against 70% | Behavioral suite passes; coverage gate remains open |
| In-network integration | `make test-integration`: 7 passed, including MinIO and S3 raw-store roundtrip | Local MinIO is verified; AWS/R2 are not |
| Dashboard quality and browser suite | 73 unit tests; lint, typecheck and production image build passed; 30 browser tests passed, 30 live-dependent tests skipped | Phase 08 browser workflows remain unverified |
| Compose configuration | `docker compose config --quiet` passed during this audit | Configuration validation only |
| Repository Ruff | `uv run ruff check .` and `uv run ruff format --check .` pass with a writable temporary uv cache | Quality gate passed locally |
| Repository Pyright | `uv run pyright`: 0 errors with a writable temporary uv cache | Quality gate passed locally |
| Git history | Baseline Git repository initialized with commit `ba899ea`; no prior remote/history was available | Local hooks, status, log and secret-pattern audit are now usable; remote CI/history remains unavailable |

Sources: [implementation tracker](IMPLEMENTATION_TRACKER.md), [Phase 08 report](PHASE_08_COMPLETION_REPORT.md), and [Phase 01 report](PHASE_01_COMPLETION_REPORT.md).

## Latest local execution

On 2026-12-08/09, `make test-integration` passed 7/7. After refreshing both API and dashboard containers, `bash scripts/health-check.sh` reported a ready API, healthy PostgreSQL/Redis/MinIO/Qdrant, and a reachable dashboard. Dashboard lint, typecheck, 73 unit tests, production build and image build passed. The full Chromium/Firefox browser suite passed 30 tests and skipped 30 live-dependent cases. Against the local Keycloak realm, disposable TOTP and recovery-code login, registration, login/error forms and legal footer checks passed; the real authorization-code exchange was skipped without an authorized test username/password. The 48-case viewport/Axe matrix passed, with 112 authentication screenshots now present across the broader recorded matrix. Production-mode legal status and development draft variants passed focused browser checks. Focused Compose processing/storage tests passed 14/14 after the Silver Parquet checksum and manifest correction; private upload/download tests passed 9/9. Gold publication now writes and reads back a provider manifest before commit; its success and corruption tests passed. The full Compose Python suite passed 200 tests, but its required coverage gate failed at 56.82% versus 70%. Repository-wide Ruff, Ruff format and Pyright pass; `alembic check` reports no new upgrade operations. The API image build succeeded after a transient Dagster wheel timeout. No external-provider acceptance is claimed.

The coverage JSON from that run is stored outside the repository at `/tmp/core-phase-coverage/coverage.json`. The largest uncovered modules are `storage.py` (420 missed statements), orchestration `executor.py` (360), orchestration `scheduler.py` (274), pipeline endpoints (257), database connectors (223), and connector operations (195). Q-01 requires behavioral tests of these paths; the threshold must remain at 70%.

## Phase 01 — repository foundation

Source: [specification](PHASE_01_REPOSITORY.md) and [completion report](PHASE_01_COMPLETION_REPORT.md). Status: **blocked pending a current full acceptance run**. Later checks resolved the historical PostgreSQL, Redis, Qdrant, MinIO, image-build, and local-dashboard availability blockers; the complete Phase 01 matrix has not been rerun.

- [ ] **P01-01 · Engineering:** Rerun live application startup, `/health/ready`, dependency readiness, and dashboard-to-API browser checks at desktop and mobile sizes. **Done when:** all required responses and screenshots are recorded against the current stack.
- [ ] **P01-02 · Engineering:** Verify persistent-volume continuity and an isolated restore/restart path without deleting existing data. **Done when:** before/after data checks and the restore procedure are recorded.
- [ ] **P01-03 · Engineering/environment:** Run the full Phase 01 quality, build, integration, Mermaid syntax, and hook matrix in a workspace with Git metadata. **Done when:** every required check passes and remote CI run evidence is linked; keep the item open while remote CI is blocked.
- [x] **P01-04 · Engineering/environment:** Recover or provide Git metadata for history, status, hook, and committed-secret checks. **Evidence:** baseline repository initialized at commit `ba899ea`; status/log pass and a common-secret pattern scan found no private-key/AWS credential signatures.

## Phase 02 — backend platform

Source: [specification](PHASE_02_BACKEND.md) and [completion report](PHASE_02_COMPLETION_REPORT.md). Status: **implemented; current acceptance rerun needed**. Its MinIO blocker is historical.

- [ ] **P02-01 · Engineering:** Rerun migration upgrade/downgrade on an isolated database, drift check, metadata API contract and denial/failure tests, Celery diagnostic, and current PostgreSQL/Redis/Qdrant/MinIO integration. **Done when:** the complete Phase 02 matrix passes with no unavailable-service skips and evidence is recorded.
- [ ] **P02-02 · Engineering:** Update Phase 02 status and report after P02-01, replacing the obsolete MinIO blocker with the actual current result. **Done when:** the report and implementation tracker agree.

## Phase 03 — authentication and authorization

Sources: [specification](PHASE_03_AUTHENTICATION.md), [authentication audit](../authentication/AUTHENTICATION_AUDIT.md), and [completion report](PHASE_03_COMPLETION_REPORT.md). Status: **local flows implemented; external and recovery acceptance open**. Local password login, registration, TOTP, recovery codes, invitation delivery through Mailpit, and auth viewport/accessibility evidence are already recorded.

- [ ] **P03-01 · External:** Verify authorized Google and GitHub sign-in callbacks, cancellation, provider outage/error handling, account linking, and duplicate-email behavior with disposable authorized accounts. **Done when:** each provider path has a recorded browser/API result; test accounts are disposed of according to the agreed plan. Local redirect verification passes and the Google page currently displayed PesaGuard branding rather than Core, so callback completion is not claimed.
- [ ] **P03-02 · Owner/external:** Confirm Google OAuth app name/branding and registered callback configuration. **Done when:** the intended app identity and production callback are confirmed by the account owner.
- [ ] **P03-03 · External:** Configure production SMTP and authenticated sender domain, then test registration, recovery, and invitation delivery to authorized inboxes. **Done when:** real delivery, failure handling, and sender authentication are evidenced without storing credentials in reports.
- [ ] **P03-04 · Engineering:** Reproduce the historical expired-action/`KC_RESTART` failure and verify fresh sign-in recovery, expired password/email links, and multi-tab behavior. **Done when:** a browser trace and successful return to an authenticated dashboard are recorded.
- [ ] **P03-05 · Engineering/security:** Rerun complete permission, tenant-isolation, denied-access, and secret-exposure acceptance against the current API and identity realm. **Done when:** the Phase 03 acceptance criteria pass and the compensating isolation boundary is documented with current evidence.

## Phase 04 — frontend dashboard

Sources: [specification](PHASE_04_FRONTEND.md), [visual parity report](PHASE_04_LIVE_VISUAL_PARITY_REPORT.md), and [completion report](PHASE_04_COMPLETION_REPORT.md). Status: **implemented locally; current live acceptance and report reconciliation needed**. A later Phase 05 check verified local Keycloak-to-dashboard login, so the older redirect-URI blocker is stale.

- [ ] **P04-01 · Engineering:** Run authenticated browser acceptance across the active API-backed workspace routes, including navigation, permissions, loading/error/retry states, themes, and representative responsive widths. **Done when:** screenshots, accessibility results, and real API responses are recorded.
- [x] **P04-02 · Engineering:** Reconcile the Phase 04 report with the later successful local Keycloak callback and the current demo/live parity limits. **Evidence:** On 2026-12-09, the [completion report](PHASE_04_COMPLETION_REPORT.md) labels the original redirect rejection as historical and records current local browser results; the [visual parity report](PHASE_04_LIVE_VISUAL_PARITY_REPORT.md) states the supported live subset and open authenticated acceptance. No future-phase feature parity is claimed.
- [ ] **P04-03 · External:** Include the real social-provider paths in frontend acceptance after P03-01/P03-02. **Done when:** authorized callbacks land on the intended dashboard state and provider failures show safe recovery.

## Phase 05 — connectors and ingestion

Sources: [specification](PHASE_05_CONNECTORS.md) and [completion report](PHASE_05_COMPLETION_REPORT.md). Status: **implemented locally; external Google Drive acceptance open**.

- [ ] **P05-01 · External:** Exercise Google Drive connection, token refresh, discovery, extraction, failure/retry, and dashboard flow with an authorized account. **Done when:** a real isolated source produces durable batch, manifest, and checkpoint evidence.
- [ ] **P05-02 · Engineering:** Reconcile the per-connector verification matrix with the later report of live PostgreSQL/MySQL/MongoDB/S3 probes; run missing controlled adapter cases where the matrix still says pending or unavailable. **Done when:** every mandatory connector has an accurate implementation and verification status.
- [ ] **P05-03 · Engineering/external:** Measure bounded ingestion on representative authorized workloads. **Done when:** results, limits, and the environment are recorded; no production performance claim is made from fixture tests.

## Phase 06 — orchestration

Sources: [phase report](PHASE_06_ORCHESTRATION.md) and [ADR-020](../architecture/decisions/ADR-020-phase-06-orchestration-integration.md). Status: **completed for the accepted single-host scope**. On 2026-12-08, the isolated HTTP API, Compose Beat, Redis, Compose worker, PostgreSQL, and persistent local Dagster storage passed live lifecycle and recovery acceptance, including a final acceptance run against rebuilt API, worker, and scheduler images. Multi-host execution is explicitly out of scope.

- [x] **P06-01 · Engineering:** Run an isolated HTTP API → Compose Beat → Redis → Compose worker → Dagster pipeline, including Core run/task/attempt/log/metric, outbox, broker, occurrence, and persisted Dagster checks. **Evidence:** manual run `389e8fb3-7701-491e-90b9-e6fe892f1d59`, scheduled run `d242ef54-b746-485b-ab6f-b7be45fce0fe`, succeeded schedule occurrence, and persisted task/attempt/metric/Dagster state checked on 2026-12-08.
- [x] **P06-02 · Engineering:** Exercise retry exhaustion, timeout/cancellation, dead-letter recovery, schedule backfill, event subscription, signed webhook, stale queued/running reconciliation, cron misfire/overlap policies, timezone and schedule windows against isolated real services. **Evidence:** the final rebuilt-image HTTP suite verified event-subscription run `c006ce67-a3b8-4f89-821d-21c4f63117e1`, signed webhook replay/run `d5783410-bf09-4b34-91dd-f4ad4e7f1dc6`, two-run idempotent backfill, retry exhaustion/DLQ, and timeout reconciliation; cancellation, stale-state recovery, and the cron policy matrix were also verified in the isolated Compose project on 2026-12-08.
- [x] **P06-03 · Engineering/architecture:** Resolve the multi-host execution requirement against the accepted single-host Dagster design. **Decision:** retain bounded single-host multiprocessing with shared local Dagster storage; do not claim multi-host support. This boundary is documented in [ADR-020](../architecture/decisions/ADR-020-phase-06-orchestration-integration.md) and the [Phase 06 report](PHASE_06_ORCHESTRATION.md).

## Phase 07 — processing

Source: [phase report](PHASE_07_PROCESSING.md). Status: **complete for the documented local slice**. No standalone Phase 07 gap is currently recorded.

- [ ] **P07-01 · Engineering:** Verify the Phase 07 processing contract through Phase 08 Bronze → Silver/quarantine → authorized Gold publication and dataset-version workflows. **Done when:** real storage objects, checksums, quarantine rows, and immutable publication records agree end to end. This is a Phase 08 integration gate, not a reversal of the local Phase 07 result.

## Phase 08 — cloud storage and data lake

Sources: [phase specification](PHASE_08_CLOUD_STORAGE.md), [completion report](PHASE_08_COMPLETION_REPORT.md), [ADR-023](../architecture/decisions/ADR-023-phase-08-raw-storage-seam.md), and the owner-provided Phase 08 brief. Status: **in progress; completion locked**. Local MinIO and the S3 raw adapter passed real isolated integration checks. Every mandatory capability in the brief must reach `VERIFIED` before completion.

- [ ] **P08-01 · External:** Verify AWS S3 and Cloudflare R2 against isolated authorized buckets and scoped credentials. **Done when:** provider-specific connection, write/read/integrity, signed-access, failure, and cleanup results are recorded for each provider.
- [ ] **P08-02 · Engineering:** Complete and test connection update/rotation, default selection, and safe migration with old keys and objects still readable. **Done when:** live provider changes and rollback are exercised without data loss.
- [ ] **P08-03 · Engineering:** Verify Bronze manifests and Phase 05 checkpoint ordering, Phase 06 storage operations, and the full Phase 07 Silver/quarantine/Gold publication path. **Done when:** successful and failed transactions produce the expected objects, manifests, versions, and checkpoints.
- [ ] **P08-04 · Engineering:** Resolve the report's conflicting immutable dataset-version statements and verify immutable committed versions, manifests, integrity checks, partitioning, previews, and JSONL/CSV/Parquet exports. **Current evidence:** Silver Parquet checksum and manifest roundtrip passed with a real local store; Gold provider manifest success/corruption tests passed. Existing Gold references need inventory, and live publication and immutability remain open. **Done when:** each mandatory criterion has a passing API/integration test and recorded object evidence.
- [ ] **P08-05 · Engineering:** Complete browser direct/multipart upload, queue/cancellation, secure small and streamed downloads, interrupted transfer recovery, object browser/details, and export workflows. **Done when:** real API-backed browser tests and screenshots pass with no internal MinIO URL exposed to the browser.
- [ ] **P08-06 · Engineering:** Verify concurrent quota reservations, safe deletion, retention execution, legal-hold/delete races, and account deletion integration. **Done when:** isolated concurrency and failure tests prove policy enforcement and audit records.
- [ ] **P08-07 · Engineering/external:** Implement and verify provider-level object locking where required by the Phase 08 brief. **Done when:** provider policy and Core hold behavior pass live tests; Core-only holds are not described as provider WORM.
- [ ] **P08-08 · Engineering:** Finish provider inventory reconciliation, object migration/copy, orphan handling, historical Silver checksum inventory, and backup/restore. **Done when:** an isolated restore and failure-injection run recover metadata and objects consistently; prior RustFS data and versions created before the Parquet checksum correction are assessed before any migration or repair.
- [ ] **P08-09 · Engineering:** Complete API-backed storage metrics, audit/activity, all required dashboard views, theme/accessibility/responsive checks, and visual evidence. **Done when:** the brief's page and viewport matrix is recorded against real backend responses.
- [ ] **P08-10 · Engineering:** Run storage security, tenant-isolation, failure-recovery, performance, previous-phase regression, and full Phase 08 acceptance suites. **Done when:** every mandatory row in the capability matrix is `VERIFIED` with file, endpoint, migration, test command, result, and evidence.

## Shared quality, release, and documentation gates

- [ ] **Q-01 · Engineering:** Raise repository-wide Python coverage from the latest recorded 56.82% to at least the configured 70%, using meaningful behavioral tests. **Done when:** the default full pytest command exits zero with the threshold intact.
- [x] **Q-02 · Engineering:** Resolve the Ruff import-order error and all current repository-wide Pyright errors. **Evidence:** On 2026-12-08, `UV_CACHE_DIR=/tmp/core-uv-cache UV_NO_SYNC=1 uv run ruff check .`, `uv run ruff format --check .`, and `uv run pyright` all passed; Pyright reported 0 errors. Recheck after later code changes.
- [ ] **Q-03 · Engineering:** Run the current pnpm lint, typecheck, unit, browser, and build gates and current Compose integration suite after the remaining code changes. **Done when:** results are recorded with no required skipped tests.
- [ ] **Q-04 · Engineering:** Reconcile obsolete MinIO, redirect-URI, test-count, and provider-verification statements across the tracker and phase reports. **Done when:** reports distinguish historical results from current evidence and agree on each phase's completion status.
- [ ] **Q-05 · Owner/counsel/engineering:** Complete the separate legal review and versioned-acceptance work before publishing policies or offering acceptance. **Done when:** verified owner facts and counsel-approved documents, publication approval, immutable versions, server-side acceptance records, and registration/social-flow tests exist. Until then, legal routes remain status-only. See the [legal report](../legal/COMPLETION_REPORT.md).

Phases 09–16 and demo-only features owned by those phases are outside this tracker. They are not counted as missing Phase 01–08 work unless a Phase 01–08 acceptance criterion explicitly depends on them.
