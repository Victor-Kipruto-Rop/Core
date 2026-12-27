# Implementation tracker

Authentication recovery (2026-12-16): the three-case live local Chromium suite
passed expired verification/password links, fresh multi-tab verification,
authenticated dashboard return, and lost-Keycloak-cookie restart. Keycloak's
theme fallback and dashboard client base URL now target the running port 3000.
P03-04 is locally complete; OAuth provider-account and production-email
acceptance remain open in the Phase 03 tracker.
Local account-security acceptance also passed: password and MFA change emails,
one changed-source-IP alert without a same-address duplicate, and rejection of
a pre-deletion refresh token after worker-driven Keycloak identity deletion.
P03-16 is complete locally. Production email and external account callbacks
remain open.

Authentication verification (2026-12-15): direct FastAPI logout now requests
all-session Keycloak revocation and fails closed; a disposable local identity
confirmed the service client's 204 response. The Chromium reset flow passed
with a disposable local test client and confirmed password-change security mail
in Mailpit. All workspace-ID routes have an automated permission-gate check.
Production SMTP and provider callback testing still need an authorized sender
domain and disposable Google/GitHub user logins.

Authentication follow-up (2026-12-15): Core account deletion now queues
durable Keycloak identity removal, dashboard security settings list sessions
and selectively revoke them, and all-session revocation uses a subject
generation marker. A disposable Chromium registration, verification, security
email, dashboard deletion, and worker-driven Keycloak deletion passed.
Google/GitHub callback and linking acceptance remains blocked by
unavailable provider test user logins; production SMTP is unverified. See the
[authentication audit](../authentication/AUTHENTICATION_AUDIT.md).

The [Phase 01–08 remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md)
lists open acceptance items, completion evidence, and external dependencies.

## Project and environment management (2026-12-16)

Projects now support scoped access roles, edit/archive/restore/permanent delete,
and per-workspace project selection. Each project has development, staging,
and production environments with validated non-secret configuration,
encrypted write-only variables, and validated CPU/memory/storage/concurrency
settings. Migration `b1c2d3e4f5a6` is applied to the local Compose database;
Alembic reports no schema drift. Full API verification passed (623 passed,
17 opt-in/infrastructure tests skipped); full dashboard verification passed
(212 tests across 50 files), as did dashboard lint, typecheck, production build,
API Ruff, formatting, and Pyright.

The management API and dashboard are implemented, but existing workspace
resources are not yet assigned to projects. The global selector is context
only; resource limits are configuration and are not enforced by the current
execution service, and environment variables are not injected into jobs.
Production deployment and execution-service integration remain unverified.
See [ADR-047](../architecture/decisions/ADR-047-project-environments-and-access.md)
and the [Phase 04 report](PHASE_04_COMPLETION_REPORT.md).

## Workspace and organization management (2026-12-16)

Individual and organization workspaces now share the existing tenant boundary;
organization profiles are validated and persisted. Verified invitees can
accept or reject invitations. Owners can manage members, transfer ownership,
configure enforced member and embedding limits, suspend/reactivate, or
soft-delete a workspace. Dashboard settings show usage and link to audited
activity history. Full verification passed: Python suite 687 passed/25 skipped
at 71.10% coverage; dashboard suite 209 passed across 49 files; production
dashboard build, dashboard lint/typecheck, API Pyright/Ruff and Ruff formatting
passed. Prettier passes for all workspace-related files. The repository-wide
quality target still stops at Prettier on six unrelated dashboard files.

On 2026-12-16 the local Compose database was upgraded from `ad16e5f6a7b8`
through `f0e1d2c3b4a5`; Alembic found no schema drift, 13 existing workspaces
are individual, both owner-only permissions are present, and API health
returned HTTP 200. Production deployment remains unverified.

## Public contact page (2026-12-15)

The marketing `/contact` route now contains the existing header/footer and a
centered, responsive form. The same-origin proxy forwards to `POST /api/v1/contact`.
The API validates and stores an inquiry with a reference, timestamp and `Received`
status, then attempts confirmation and support mail. Redis rate limiting and a
honeypot are in place. Intake requires `API_BASE_URL`, `CONTACT_SUPPORT_EMAIL`,
SMTP configuration and the new migration. The backend does not yet retry failed
email deliveries; production persistence, real SMTP delivery and browser
submission have not been verified against isolated infrastructure. The marketing
app provides a shared toast host and inline feedback. See
[ADR-045](../architecture/decisions/ADR-045-public-contact-inquiries.md) and the
[contact test report](PUBLIC_CONTACT_TEST_REPORT.md).

## Public marketing site (2026-12-15)

The marketing homepage now consolidates Product, Features, Solutions,
Integrations and Pricing. Their former routes redirect to homepage anchors;
documentation, security, legal and status routes remain separate. The
homepage includes searchable supported integrations, availability labels,
planned deployment models, an illustrative dashboard, security information,
FAQ and final CTA. Pricing and deployment details remain explicitly
unpublished or planned rather than represented as available services.
The dashboard demonstration has eight accessible tabs with arrow-key and
Home/End navigation; all sample content is labeled illustrative.

Earlier verification: marketing lint, type-check and production build passed.
Browser checks confirmed all sections, anchor redirects, active navigation, integration
search/category/detail interactions, FAQ expansion, reduced-motion behavior
and loaded images. The eight dashboard tabs and keyboard navigation were
verified; no horizontal overflow was found at 320, 390, 768, 1024 or 1440px.
The 403, 404, 500 and 503 screens use a simple centered error card, separate
from the grid-backed maintenance frame; each shows the standard site
navigation/footer only once. The 503 view was checked at 320–1440px without
horizontal overflow, and the 403, 404, 503 and maintenance routes render in
the preview.
The production preview returned HTTP 200 on the LAN address.

### Public system status feed (2026-12-15)

The public `/status` page now reads a sanitized service catalog, Core API
summary and recorded daily uptime from Prometheus through server-side,
allow-listed routes. Services without telemetry are shown as unknown; only
Core API has measured uptime. The dashboard Help page can link to the public
status page through
`NEXT_PUBLIC_STATUS_URL`. The feed explicitly reports partial coverage: no
public website, dashboard or authentication probes are connected, and public
incident/maintenance publishing, subscriptions, RSS/webhooks, administration
and independent status hosting remain unimplemented. It does not claim
full-platform health or an availability objective. See
[ADR-043](../architecture/decisions/ADR-043-public-system-status-feed.md).

Verification (2026-12-15): 17 focused API tests pass; changed API files pass
Ruff check/format and Pyright. Marketing type-check, lint and all 14 article
link checks pass; the isolated production build generated 37 pages and both
status proxy routes. Dashboard type-check and all five Help tests pass, and
`docker compose config --quiet` passes. A built isolated API reports ready;
the public summary and uptime endpoints return HTTP 200 with live Prometheus
data. The summary correctly shows the Core API operational while full-platform
status remains unknown, and the uptime response includes incomplete coverage
instead of fabricating uptime. The rebuilt preview and both same-origin status
proxies return HTTP 200 on localhost and the current host address. Browser
checks confirmed live measurements, period selection and no horizontal
overflow at 320, 390, 768 or 1440px.

Grouped catalog verification (2026-12-15): all seven focused public status API
tests pass with `uv run pytest --no-cov apps/api/tests/test_public_status_api.py
-q`; the ordinary single-file run hits the repository-wide 70% coverage gate
because it measures only that file. Status API Ruff check/format and Pyright
pass. Marketing type-check, lint, docs validation and production build pass.
The refreshed port-3304 preview returns HTTP 200 and displays two groups,
seven service rows and 90 bars per row; six unmonitored services remain
unknown. Browser checks confirm no horizontal overflow at 320, 390, 768 and
1440px.

The shared Compose API on port 8000 was not replaced: live checks use a
separate API verification container on loopback port 18001, which was left
untouched. The refreshed port-3304 preview uses a separate updated API
container on loopback port 18002. This is local verification, not a production
deployment. External probes, public incident/maintenance workflows,
subscriptions, operator controls and independent hosting remain open.

### Documentation portal feedback (2026-12-15)

Documentation articles, the documentation index and API reference now include
a shared helpful/not-helpful control. Helpful votes submit directly; an
unhelpful vote reveals improvement categories and optional details. A
same-origin marketing route forwards submissions to the anonymous public API,
which validates and rate-limits requests and persists them in PostgreSQL.
Success is displayed only after the API confirms the database commit; missing
configuration and upstream failures remain visible errors. The record does
not include user identity or client IP. See
[ADR-044](../architecture/decisions/ADR-044-public-documentation-feedback.md)
and the [marketing site guide](../frontend/marketing-site.md).

Verification on 2026-12-15: all 5 focused API tests pass; changed API files
pass Ruff check/format and Pyright; marketing typecheck and production build
pass; the build validates all 14 documentation articles and internal links.
Alembic offline SQL for revision `7a11b2c3d4e5` → `8b12c3d4e5f6` renders the
feedback table and both indexes. A full-history offline render remains blocked
by the earlier Phase 08 revision `c9d8e7f6a5b4`, which queries existing
database rows during upgrade. The feedback migration was not applied to a
database.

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
375 host tests with 8 host-network skips after storage test-fixture correction,
Silver Parquet checksum/manifest fixes, Gold manifest readback verification,
and shared Dagster I/O behavioral tests. The default command still exits nonzero
because coverage is 70.00% against 70%. Repository-wide Ruff, Ruff format,
Pyright, 93 dashboard unit tests, the production build, and 8/8 Compose integrations pass. The live
health check reports PostgreSQL, Redis, MinIO, and Qdrant healthy; the seven
isolated integration tests pass; Alembic detects no schema drift. The full
Chromium/Firefox browser suite previously passed 29 fixture-backed tests and
skipped 30 live-dependent cases; focused Chromium and Firefox command-search
resource navigation regressions now pass after switching the result to a Next Link.
Local Keycloak and legal-page checks passed separately. Remaining browser
acceptance and phase-specific workflows are tracked separately
in the [remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

| Phase                                   | Status                                                                  | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 Repository                           | In progress / remote CI and container scan blocked                         | On 2026-12-14, the patched API/worker/scheduler images were deployed and live API readiness, version, and OpenAPI checks passed. The Python suite passed 607 tests/25 host-infrastructure skips at 70.16% coverage; the separate Compose integration suite passed 8/8. Ruff check/format and Pyright passed; dashboard lint/typecheck and 162 tests passed. Three focused Chromium accessibility/keyboard E2E checks passed. All 78 Mermaid sources rendered to nonempty SVGs, and all 78 Markdown previews match. Current-tree Gitleaks scanned 357 MB and reported 20 redacted candidates, including six in ignored `.env` entries; reviewed source/test matches were runtime error text and synthetic fixtures, with no committed credential confirmed. Trivy 0.67.2 timed out downloading its database. The full Compose profile restarted in 201.5s with PostgreSQL counts and a Redis sentinel preserved; Redis, MinIO, and Qdrant sentinels also survived individual restarts. Fresh API/dashboard/Keycloak image build completed in 794.67s and API/dashboard images were deployed. `pnpm audit --prod` and the post-remediation `pip-audit` are clean. Manual GitHub dispatch is configured, but fresh CI/Security/Docker runs failed before runner assignment because GitHub reports an account billing lock; `main` is unprotected and no PR runs exist. Authenticated OIDC workspace creation/overview passed; failure/retry, valid degraded-state screenshots, full screen-reader acceptance, and a controlled idle baseline remain incomplete. The latest shared-host sample showed 39–52% CPU idle. Verified completion is 35/43 (81.4%) on the current worktree; see [Phase 01 checklist](PHASE_01_CHECKLIST.md), [test report](PHASE_01_TEST_REPORT.md), and [completion report](PHASE_01_COMPLETION_REPORT.md). |
| 02 Backend                              | Implemented / locally accepted                                          | Alembic upgrade/downgrade/drift, Celery diagnostics, API contracts, and 8/8 in-network infrastructure integrations pass. Staging configuration rejects development defaults; deployment remains unverified. AWS/R2 remains external. |
| 03 Authentication                       | Locally accepted / externally blocked                                   | Keycloak 26.3.5 registration, verification, password recovery, TOTP/recovery-code MFA, refresh rotation, protected routes, account deletion, and Core session controls passed local acceptance. Real Chromium checks covered expired action links, lost restart cookies, password/MFA/source-IP security emails, worker-driven Keycloak deletion, and rejection of a pre-deletion refresh token. Production SMTP, authorized Google/GitHub account callbacks, and OAuth app-brand confirmation remain external blockers. |
| 04 Frontend                             | Implemented / externally blocked                                        | The Core brand is applied across dashboard, metadata, Keycloak labels, API display name, wordmarks, and branding documentation. The live API-backed workspace shell and overview match the `/demo` design, with permission-aware live metrics, charts and lists. Verified users with no workspace now enter standalone onboarding; owner setup includes individual/organization profiles, workspace-scoped first-project creation, provider selection, resumable progress, explicit optional skips, and standalone source/storage/pipeline routes without dashboard chrome. API readiness guards project and infrastructure requirements; destination and pipeline skips persist. Verification: 210 dashboard tests passed, production build, typecheck/lint/format, Chromium onboarding acceptance, 16 focused API tests, API Ruff/Pyright, and Alembic single-head check passed. Full Python checks were environment/order-sensitive: the coverage run had 689 passed/25 skipped and one full-suite-only config failure; the no-coverage run had 695 passed/25 skipped and one Redis-dependent logout failure (Redis unavailable at localhost:6379). Full cross-browser Playwright matrix and live authenticated onboarding acceptance remain incomplete. Live Google/GitHub authorized-account callbacks, linking, and Google app-brand confirmation remain outstanding. |
| Core brand (cross-cutting)              | Implemented / externally blocked                                        | Canonical identity, generated web/PWA/email assets, dashboard and API metadata, Keycloak theme source, and deterministic brand audit are implemented. Production public origin, live Keycloak theme activation, transactional email rendering, and external OAuth verification remain deployment-owned; see [brand completion report](../branding/COMPLETION_REPORT.md).                                                                                                                                                                                                                                                                                                                                                                                   |
| 05 Connectors                           | Implemented / externally blocked only by OAuth                          | Core SDK and executable REST, GraphQL, SQL, MongoDB, file, S3/RustFS, RSS, webhook, and Google Drive adapters are implemented. Live Compose probes pass for PostgreSQL, MySQL, MongoDB, and signed RustFS/S3 object operations. Authenticated Keycloak-to-dashboard browser login passes with real cookies. Dashboard lint/typecheck/build pass and 65 dashboard tests pass; 117 backend API tests pass. Phase 5 migration SQL renders successfully. Authorized Google Drive OAuth verification requires external client credentials and an authorized account.                                                                                                                                                                                            |
| 06 Orchestration                        | Completed for accepted single-host scope                                | Isolated full Compose acceptance verified HTTP API, Beat, Redis, worker and persistent Dagster execution across manual/scheduled runs, retries, timeouts, dead letters, backfills, event/webhook triggers, stale-run recovery, cancellation, misfire/overlap policies, timezone and schedule windows. Multi-host execution and unsupported advanced node types remain explicit scope exclusions; see [Phase 06 report](./PHASE_06_ORCHESTRATION.md).                                                                                                                                                                                                                                                                                                       |
| Legal documents (Phase 03/04 extension) | In progress / pending legal approval                                    | Public status routes and a shared Core legal layout replace short placeholders. Owner/counsel review drafts, a source-cited evidence table and open questions are in `docs/legal/`. No approved Privacy Policy, Terms, effective dates, versioned acceptance, or PDF is available. See [legal report](../legal/COMPLETION_REPORT.md).                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 07 Processing                           | Completed                                                               | Polars/DuckDB contracts, quality-rule splitting, durable quarantine records, local valid/quarantine storage, dataset versions, pipeline/Dagster task integration and an API-backed dashboard are implemented. Local MinIO now runs and passes Phase 08 integration checks. Historical Phase 07 snapshot: 149 backend tests with 6 host-infrastructure skips, 67 dashboard tests, and clean migration drift at `a1b2c3d4e5f6`.                                                                                                                                                                                                                                                                                                                              |
| 08 Cloud storage                        | Implemented / externally blocked                                        | Storage metadata, provider settings, live MinIO connection/upload/authenticated bounded read and checksum roundtrip, Bronze/Silver/Gold/quarantine publication, exports, multipart primitives, quotas, retention, Core-level legal holds, reconciliation and dashboard are implemented. Authorized AWS S3/R2, full browser multipart/E2E, backup restore and external security acceptance remain open. See [Phase 08 report](PHASE_08_COMPLETION_REPORT.md).                                                                                                                                                                                                                                                                                               |
| 09 Data catalog                         | Completed                                                               | Workspace-scoped schema/profile catalog, full-text search, audited metadata and classification review, provenance-backed lineage, and searchable glossary are verified. Migration `a6b7c8d9e0f1` is applied. Python suite: 423 passed/7 host-service skips; Compose integration: 8/8; dashboard unit: 130 passed; Chromium/Firefox browser acceptance: 8/8. PostgreSQL-backed RBAC/tenant isolation passes. At 50,000 datasets, search p95 is 256.2 ms (500 ms limit), and profile/version retrieval p95 is 13.0 ms (250 ms limit). Pyright, Ruff, dashboard type/lint/format, and production build pass. Dagster-owned tables are excluded from Core comparison; the current check reports no catalog migration drift. See [Phase 09 checklist](./PHASE_09_CHECKLIST.md). |
| 10 Monitoring                           | In progress / final authenticated logs check pending                    | The isolated stack, PostgreSQL migration, 12/12 Prometheus targets, workspace/platform RBAC, live Loki/Tempo queries, measured SLOs, Alertmanager acknowledgment/silence/recovery, and 10k/100k/1m performance thresholds are verified. Local OIDC sign-in, workspace onboarding, and live monitoring overview/API workflows passed. Repository-wide `make check` is green: 435 Python tests, 10 infrastructure skips, 70.03% coverage, and 133 dashboard tests. The authenticated 24-hour logs page still needs rechecking after the Loki timeout was raised to 10 seconds; the browser session expired and no E2E credentials are configured. See [Phase 10 checklist](PHASE_10_CHECKLIST.md) and [completion report](PHASE_10_COMPLETION_REPORT.md). |
| 11 Notifications                        | In progress / unaccepted                                                | Persistent inbox, outbox templates, channel APIs, encrypted credentials, retries, settings UI, authenticated SSE, daily/weekly digest grouping, and Alertmanager synchronization are implemented. Workspace-scoped rule evaluation, history, alert assignment/silencing, escalation policies/workers, and connected dashboard screens were added on 2026-12-13. Migration `7a11b2c3d4e5` passed isolated migration/schema checks and is now applied to the backed-up persistent Compose database; the current API image is deployed. Alembic comparison excludes Dagster-owned tables and reports no new operations. Local OIDC browser checks verified preferences/channel setup and Mailpit accepted a test email; the inbox remained empty. Authenticated browser streaming, live tenant and provider acceptance, full event coverage, retention, maintenance windows, unsubscribe, and production load remain open. See [Phase 11 checklist](PHASE_11_CHECKLIST.md). |
| 12 Vector indexing | In progress / unaccepted | Live PostgreSQL is now at `7a11b2c3d4e5` after applying Phase 11 to the backed-up database; it includes Phase 13 chunk search and safe model-migration state. Live PostgreSQL/Qdrant document ACL acceptance passes owner/grantee/stranger, grant/revoke, legacy, cross-workspace, and membership suspend/reactivate/remove checks; suspended/removed users are denied vector and hybrid retrieval. Reconciliation, worker partial-upsert cleanup/retry and cancellation acceptance pass; the populated 1,000-point snapshot/restore test passes with checksum and exact ID/count verification. The local Redis cache was verified with Ollama: a real 384-dimensional embedding was cached for seven days and returned on the second call. Live PostgreSQL quota tests cover concurrent reservations, month-boundary exclusion and failure accounting. Model migration and reconciliation pass against live PostgreSQL/Qdrant with deterministic provider adapters. The authenticated OIDC → MinIO upload → Ollama indexing → vector search flow, detail tabs, populated-index restart and cited-answer restart are captured in the Phase 12/13 reports. A fresh local Ollama/Qdrant acceptance also returned the expected synthetic source under workspace and owner filters. Latest full Python suite: 549 passed, 25 skipped on 2026-12-13; the opt-in PostgreSQL/Qdrant/Redis/RAG acceptance run passed 10 tests. Concurrent scheduler races, bulk legacy-policy audit, hard worker/provider termination, cleanup-failure injection, real-provider migration, off-site disaster recovery and 1k–1m performance benchmarks remain open. OpenAI billing is blocked by exhausted quota; see [Phase 12 checklist](PHASE_12_CHECKLIST.md). |
| 13 RAG engine | In progress / local-provider answer flow accepted | Authenticated hybrid retrieval, permission rechecks, persisted workspace-owned conversations/runs, abstention, citation validation, separately consented external generation, constrained analytical queries and local BM25 reranking are implemented. The dashboard exposes conversation, selected-source answers, citations and evidence. The authenticated local-provider browser flow completed OIDC sign-in, upload, Ollama indexing, retrieval and a cited answer; populated vectors and the cited answer survived full-stack restart. A fresh live Ollama completion returned answer text and token counts with external-provider authorization disabled; OpenAI transmission remains blocked by exhausted quota when provider quota is unavailable. Repository Python tests pass (514 passed, 20 skipped); live fault/cache/migration/RBAC acceptance passes 10 tests. Focused Phase 13 verification now reports 40 passed and the live PostgreSQL conversation/run acceptance reports 1 passed. Dashboard passes all 148 tests, and current Ruff, Pyright, lint, typecheck, production build and Docker image builds pass. Remote-object-store analytical query acceptance, streaming cancellation/recovery, corpus-level reranking quality, provider billing reconciliation and 1k–1m performance/relevance remain open. See [Phase 13 checklist](PHASE_13_CHECKLIST.md), [test report](PHASE_13_TEST_REPORT.md), and [completion report](PHASE_13_COMPLETION_REPORT.md). |
| 14 Visual builder | In progress / partial acceptance | Executable task catalog/templates, saved-position graph editing, optimistic workspace draft autosave, prompt-template CRUD, retrieval evaluation, allowlisted model comparison, and streamed answers are implemented. The backed-up persistent Compose database is at `7a11b2c3d4e5`; the current API image is healthy and OpenAPI exposes Phase 14 routes. Alembic reports no new upgrade operations after excluding Dagster-owned tables. Plain Python suite: 550 passed / 25 skipped with 65.82% default coverage versus required 70%; infrastructure-enabled full suite: 569 passed / 6 skipped with 71.50% coverage; CI now provisions disposable PostgreSQL, Redis, and Qdrant for the same gate, pending a remote workflow run; disposable PostgreSQL acceptance: 5 passed; isolated Redis/Qdrant: 2 passed. Phase 14 Playwright suite: 11 passed in Chromium and 11 in Firefox; additional headed Chromium keyboard/failure/retry checks passed after one cold-load timeout was rerun. Chromium Axe checks pass. Dashboard package typecheck, lint, formatting, Ruff, and Pyright pass. All three shipped templates succeeded in isolated Dagster runs. A fresh isolated Celery worker persisted `control.fail` as `failed/TASK_EXECUTION_FAILED` and an active `control.delay` cancellation as `cancelled/CANCELLED`; a separate disposable Dagster run passed API-key-authenticated HTTP cancellation and rejected an invalid key with HTTP 401. Orca ran, but app-specific focus/speech acceptance was blocked by local auth-session Redis errors and `401` workspace requests. Local Ollama completion/streaming passed; the authorized external provider returned `provider_rate_limited` with retries disabled, on two synthetic consented attempts with retries disabled. The Python coverage gate, app-specific Orca acceptance, and successful authorized external-provider/performance acceptance remain open; the phase is not accepted. See [Phase 14 checklist](PHASE_14_CHECKLIST.md), [test report](PHASE_14_TEST_REPORT.md), and [performance targets](PHASE_14_PERFORMANCE_TARGETS.md). |
| 15 Hardening                            | In progress                                                             | Phase 01–14 audit and read-only security review started. The Python dependency findings were remediated and the final local pip-audit is clean; no vulnerabilities were identified in the bounded source review. A 2026-12-15 current-source dashboard production build passed; the final configured cross-browser run had 87 passed, 1 failed, and 40 skipped across 128 cases. The remaining failure is a repeatable Firefox invitation-page Axe crash. Runtime configuration, live provider/infrastructure boundaries, tagged secrets, coverage, performance, reliability, accessibility, and integration gates remain open. See [Phase 15 checklist](PHASE_15_CHECKLIST.md), [test report](PHASE_15_TEST_REPORT.md), and [completion report](PHASE_15_COMPLETION_REPORT.md). |
| 16 Deployment                           | Not started                                                             |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Public marketing site                  | Implemented; verified                                                  | The separate Next.js marketing app hosts the public homepage, documentation, status and error routes. Product, Features, Solutions, Integrations and Pricing are consolidated into homepage anchors; docs, security, legal and status remain separate. The standalone `/changelog` summarizes the current documented version (`0.1.0`), links each documented capability to its guide, and avoids invented release dates or repository commit history. Changelog-specific ESLint passes and documentation validation confirms 14 articles and internal links. The missing security-route stylesheet and `FileClock` import were restored; marketing lint, TypeScript check, and production build pass. The build prerenders both `/changelog` and `/security`; browser route checks return HTTP 200, and the security page has no horizontal overflow at 1440px or 390px. The 14-entry connector catalog is labeled Supported and uses the official multicolor Google Drive icon. The homepage includes text-only capabilities and a responsive illustrative dashboard with eight keyboard-navigable tabs; every sample view is marked as illustrative, not live account data. Topology markers animate independently and respect reduced motion. Marketing typography uses a 12px compact-label minimum, 16px body text, 28–36px section headings and display headings capped at 56px. The 403, 404, 500 and 503 screens use a simple centered card distinct from maintenance; normal navigation/footer appear once on error routes. Earlier browser checks verify tab semantics, keyboard behavior, no horizontal overflow at 320–1440px and HTTP 200 on the LAN preview. Contact delivery, a live status feed, pricing and legal publication remain unconfigured or approval-dependent. See [marketing site guide](../frontend/marketing-site.md) and [ADR-042](../architecture/decisions/ADR-042-public-marketing-app.md). |

## Phase 12/13 verification update — 2026-12-12

Latest local-provider acceptance supersedes the initial failed-provider state below: authenticated OIDC sign-in, MinIO upload, worker indexing through Ollama `all-minilm`, two-source vector search, hybrid retrieval and a cited Ollama `qwen2.5:1.5b` answer passed. A full-stack restart preserved the two Qdrant points and completed answer in the dashboard. Cross-document vector deletion and stale PostgreSQL chunk cleanup were fixed and live-verified. A local BM25 pass reranks authorized hybrid candidates. Answer-specific dashboard waits now cover local CPU inference; a 37-second browser request returned its cited answer in the same view. The full backend suite passed 514 tests with 20 infrastructure skips using `--no-cov`, the full dashboard suite passed 148 tests, and Pyright, lint, formatting and production build passed. OpenAI quota, cost reconciliation, off-site backup, 1k–1m benchmarks and remaining fault acceptance still block phase completion.

A bounded Qdrant-only 100k-vector synthetic benchmark now provides a partial scale datapoint: 1,204 inserts/s, 54 ms p50 / 76 ms p95 search latency and 100% exact-match recall@1. It does not establish semantic quality, end-to-end indexing throughput, representative peak resource use or 1m-vector performance; see the Phase 12/13 test reports.

The next paragraph is a historical pre-provider-availability snapshot: it records an authenticated upload and persisted abstention while Ollama was unavailable. It is superseded by the populated local-provider acceptance above, which verified real Ollama indexing/search, cited answer generation and restart persistence. The earlier order-sensitive config failures and 66% coverage result remain historical; current targeted and repository checks are recorded in the phase test reports.

## Release candidate maintenance — 2026-12-24

The candidate's Google Drive extraction now follows empty listing pages with
continuation tokens and rejects repeated tokens. The focused connector suite
passed 45 tests; controlled failures reproduced before the fix. The local
non-Docker regression executed 596 passing tests, with 12 opt-in infrastructure
checks skipped and 9 integration-marked tests deselected. Its coverage was
67.57%, below the unchanged 70% gate, so this run is not a green release check.
Ruff, formatting, and Pyright passed. Base and distributed Compose configuration
rendered with the verified Compose binary; the Docker Build workflow now
targets every custom build service (seven images) and retains the critical
vulnerability gate. Actual builds/scans, authorized provider access, hosted
checks, authenticated staging and the remaining release gates are not complete.

## Authentication layout follow-up — 2026-12-27

The independently reviewed authentication-only branch changes Next.js and the
shared Keycloak layout to one borderless column. The existing pilot release
candidate is unchanged; integration and release gates remain separate. See
[verification evidence](../frontend/AUTHENTICATION_SINGLE_COLUMN_VERIFICATION.md).
