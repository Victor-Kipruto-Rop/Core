# Implementation tracker

The [Phase 01–08 remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md)
lists open acceptance items, completion evidence, and external dependencies.

Historical Phase 08 verification snapshot (2026-12-08): the owner selected MinIO. The
[official-source image assessment](MINIO_IMAGE_ASSESSMENT.md) records the pinned
local build; the service runs healthy as non-root UID 10001 with its named volume
preserved. `make test-integration` passes seven real in-network checks, including
authenticated MinIO operations and the Phase 08 S3 raw-store roundtrip. The
latest full host Python run before the live test reported 148 passed, six
host-infrastructure skips, and 55.99% coverage against the 70% gate. Production
SMTP, authorized external OAuth accounts, and isolated AWS/R2 resources remain
unavailable. Rows below include historical phase-specific snapshots.

The later Phase 08 storage slice adds a 5 MiB direct-upload cap, authenticated
small-file downloads, metadata-checked chunked downloads through the API
proxy, and Core-level object legal holds. The internal MinIO service remains private; the seven live Compose
integration checks, including a valid stream and wrong-digest rejection, pass.
AWS S3/R2 and end-to-end browser storage workflows remain unverified. The
then-current in-network Python run passed 179 tests but the coverage gate remained at
54.39% against 70%; the dashboard passes 73 tests and its production image builds.

Current Phase 01–08 follow-up (2026-12-09): the in-network Python suite passes
200 tests after storage test-fixture correction, a Silver Parquet checksum/
manifest fix, and Gold manifest readback verification. The default command still exits nonzero because coverage is 56.82%
against 70%. Repository-wide Ruff, Ruff format, and Pyright now pass. The live
health check reports PostgreSQL, Redis, MinIO, and Qdrant healthy; the seven
isolated integration tests pass; Alembic detects no schema drift. The full
Chromium/Firefox browser suite passed 30 tests and skipped 30 live-dependent
cases; local Keycloak and legal-page checks passed separately. Remaining browser
acceptance and phase-specific workflows are tracked separately
in the [remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

| Phase | Status | Notes |
| --- | --- | --- |
| 01 Repository | Blocked | PostgreSQL, Redis, Qdrant, and local MinIO now pass real in-network integration operations. Broader Phase 01 acceptance was not rerun. |
| 02 Backend | Blocked | Local MinIO infrastructure is restored and passes its object test; broader Phase 02 acceptance was not rerun. |
| 03 Authentication | Implemented / externally blocked | Keycloak 26.3.5 TOTP/recovery enrollment and sign-in, disposable registration, invitation UI/local Mailpit delivery, live password sign-in, refresh-token rotation, logout, 112 auth screenshots, RBAC, membership lifecycle and compensating tenant isolation are verified locally. Google redirects to the configured external sign-in pages; the Google session showed PesaGuard branding, so authorized callback/account verification and production SMTP/domain delivery remain external blockers. |
| 04 Frontend | Implemented / externally blocked | The Core brand is applied across dashboard, metadata, Keycloak labels, API display name, wordmarks, and branding documentation. The live API-backed workspace shell and overview match the `/demo` design, with permission-aware live metrics, charts and lists. Live Google/GitHub provider pages load; authorized-account callbacks, linking, and Google app-brand confirmation remain outstanding. |
| Core brand (cross-cutting) | Implemented / externally blocked | Canonical identity, generated web/PWA/email assets, dashboard and API metadata, Keycloak theme source, and deterministic brand audit are implemented. Production public origin, live Keycloak theme activation, transactional email rendering, and external OAuth verification remain deployment-owned; see [brand completion report](../branding/COMPLETION_REPORT.md). |
| 05 Connectors | Implemented / externally blocked only by OAuth | Core SDK and executable REST, GraphQL, SQL, MongoDB, file, S3/RustFS, RSS, webhook, and Google Drive adapters are implemented. Live Compose probes pass for PostgreSQL, MySQL, MongoDB, and signed RustFS/S3 object operations. Authenticated Keycloak-to-dashboard browser login passes with real cookies. Dashboard lint/typecheck/build pass and 65 dashboard tests pass; 117 backend API tests pass. Phase 5 migration SQL renders successfully. Authorized Google Drive OAuth verification requires external client credentials and an authorized account. |
| 06 Orchestration | Completed for accepted single-host scope | Isolated full Compose acceptance verified HTTP API, Beat, Redis, worker and persistent Dagster execution across manual/scheduled runs, retries, timeouts, dead letters, backfills, event/webhook triggers, stale-run recovery, cancellation, misfire/overlap policies, timezone and schedule windows. Multi-host execution and unsupported advanced node types remain explicit scope exclusions; see [Phase 06 report](./PHASE_06_ORCHESTRATION.md). |
| Legal documents (Phase 03/04 extension) | In progress / pending legal approval | Public status routes and a shared Core legal layout replace short placeholders. Owner/counsel review drafts, a source-cited evidence table and open questions are in `docs/legal/`. No approved Privacy Policy, Terms, effective dates, versioned acceptance, or PDF is available. See [legal report](../legal/COMPLETION_REPORT.md). |
| 07 Processing | Completed | Polars/DuckDB contracts, quality-rule splitting, durable quarantine records, local valid/quarantine storage, dataset versions, pipeline/Dagster task integration and an API-backed dashboard are implemented. Local MinIO now runs and passes Phase 08 integration checks. Historical Phase 07 snapshot: 149 backend tests with 6 host-infrastructure skips, 67 dashboard tests, and clean migration drift at `a1b2c3d4e5f6`. |
| 08 Cloud storage | Implemented / externally blocked | Storage metadata, provider settings, live MinIO connection/upload/authenticated bounded read and checksum roundtrip, Bronze/Silver/Gold/quarantine publication, exports, multipart primitives, quotas, retention, Core-level legal holds, reconciliation and dashboard are implemented. Authorized AWS S3/R2, full browser multipart/E2E, backup restore and external security acceptance remain open. See [Phase 08 report](PHASE_08_COMPLETION_REPORT.md). |
| 09 Data catalog | Not started | |
| 10 Monitoring | Not started | |
| 11 Notifications | Not started | |
| 12 Vector indexing | Not started | |
| 13 RAG engine | Not started | |
| 14 Visual builder | Not started | |
| 15 Hardening | Not started | |
| 16 Deployment | Not started | |
