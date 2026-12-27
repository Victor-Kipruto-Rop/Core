# Phase 01–16 Remediation and Staging Readiness Plan

**Created:** 2026-12-14

**Basis:** [Phase 01–16 Deep Audit](./PHASE_01_TO_16_DEEP_AUDIT_2026-12-14.md)

**Goal:** Close mandatory phase acceptance gaps in dependency order, establish one auditable release baseline, then deploy to an authorized staging environment and verify rollback.

## Plan rules

1. Start by recording the current revision and dirty-worktree inventory. Preserve existing changes; do not reset, clean, delete, or overwrite user work to manufacture a baseline.
2. Record command, exact revision/worktree state, result, skips, and environment for every verification. Never combine green results from different snapshots into one release claim.
3. Use each phase's existing checklist as the acceptance contract. `IMPLEMENTED`, fixture-only, local-provider, and skipped results do not count as external/live acceptance.
4. Keep external gates explicit. Do not invent credentials, use production data, exceed provider consent, or claim a blocked test passed. If an owner-controlled prerequisite is unavailable, record it as blocked and stop that dependent gate.
5. Preserve persistent volumes and data. Perform provider migrations, object cleanup, backup restoration, and deployment rollback only in isolated, authorized environments with a recovery plan.
6. Do not declare staging-ready until the Phase 15 completion lock passes. Do not begin Phase 16 deployment work before that lock and required owner/legal approvals.

## Execution record

### WP00 — Baseline established (2026-12-14 UTC)

**Snapshot:** branch `main`, commit `e22907adc9c7b5338c7acc0ff2dddaf1a77da702`; worktree had 111 tracked changes/deletions and 136 untracked files (247 status entries). No files were staged or committed. Lockfile SHA-256 values were `uv.lock`: `122e4a02f765ee2ec080e76c96f4f87be9e0ca8740035974d0c4a1d93161145b`; `pnpm-lock.yaml`: `745a65c107862983e00d2c899965abd3c6470b5ad8bd4efdbe6953b6c3726f98`.

| Verification | Result |
| --- | --- |
| `uv lock --check`; `pnpm install --frozen-lockfile --offline`; `docker compose config -q` | Passed. |
| `make check` | Passed: Ruff lint; Ruff format (241 files); Pyright (0 diagnostics); dashboard lint, Prettier, and typecheck; Python 614 passed / 25 skipped / 3 warnings, 70.18% coverage; dashboard 39 test files and 164 tests passed. |
| `make test-integration` | Passed 8/8 against the local full-profile Compose services. The MySQL probe now uses a connection-scoped temporary table and the MongoDB probe uses a unique collection, preventing fixed-name cleanup from removing unrelated persistent objects. |
| `make build` | Passed: dashboard production build, Compose configuration, and local API, dashboard, and Keycloak image builds. |
| Phase 02 regression | Staging-configuration checks passed within `make check`. No real staging deployment or external identity-provider acceptance is claimed. |
| Phase 09 regression | The current suite passed; catalog PostgreSQL RBAC acceptance passed 1/1 in a rolled-back transaction, and catalog browser acceptance passed 8/8 across Chromium and Firefox. The documented 50,000-dataset performance measurements remain historical; no new scale benchmark was run for this snapshot. |
| Current-tree secret scan | Gitleaks 8.30.1 (release checksum verified) scanned a stable snapshot of 1,306 tracked/non-ignored files plus environment files. It reported 10 fully redacted candidate matches; six were in ignored root `.env`, and the remainder were source candidates. No secret values were copied into this record. The local `.env` was changed from mode `644` to owner-only `600`; candidate disposition still requires authorized review. |
| Remote release controls | The latest CI, Security, and Docker Build runs on this commit failed before runner steps; no PR run exists. `main` was unprotected at the start of WP01. |

This is a local verification baseline for the recorded commit and worktree, not a deployment or remote-CI release sign-off. The targeted PostgreSQL/browser Phase 09 reruns occurred after `make check`; the test files and application code were unchanged by those reruns.

### WP01 — Foundation gates (in progress)

- Enabled `main` branch protection: strict required checks `validate`, `dependency-and-secret-checks`, and `build`; pull requests required; admin enforcement enabled; force pushes and deletion disabled; conversation resolution required. The approval threshold is 0; no review gate was added. The policy was read back from GitHub after applying it.
- Retried the latest CI, Security, and Docker Build workflows on the recorded commit. All three retries failed before runner steps were assigned; no successful remote evidence is available. No PR can be validated without creating an authorized commit/branch, which has not been done.
- Gitleaks candidate classification, successful remote runs, image vulnerability results, authenticated degraded-state browser evidence, full keyboard/screen-reader acceptance, and controlled idle resource measurements remain open.

## Ordered work packages

### WP00 — Establish one trustworthy baseline

**Prerequisites:** None.

**Scope:** Repository-wide evidence reconciliation; Phase 02 and Phase 09 regression confirmation.

- Record branch, current commit, `git status --short`, lockfile revisions, and which worktree changes are user-owned. Do not stage or commit without authorization.
- Reconcile the conflicting Python test/coverage snapshots (607/70.16%, 550/65.82%, infrastructure-enabled 569/71.50%, and older 407/70.69%) by running the canonical documented commands on the same recorded revision and configuration.
- Re-run only the smallest relevant current checks first; then run the agreed full baseline: Python tests and coverage, frontend lint/typecheck/tests/build, Ruff/format, Pyright, Compose config, and in-network integration.
- Confirm Phase 02 staging-settings tests and Phase 09 completion evidence remain valid against that baseline. Keep Phase 02 local acceptance distinct from a real staging deployment.
- Reconcile Phase 01's stale Docker-build status with the current successful local `make build` result. Review older report snapshots and clearly label historical evidence.

**Exit gate:** One dated baseline table identifies the exact revision/configuration and records reproducible results, failures, skips, and external blockers. No unrelated dirty-worktree files are altered.

### WP01 — Close Phase 01 foundation and release-control gates

**Prerequisites:** WP00.

- Resolve the GitHub account billing lock with the repository owner, then execute CI, Security, and Docker Build workflows on the chosen revision.
- Create/validate PR checks and configure branch protection for `main`; record successful required checks and policy evidence.
- Produce a container vulnerability/SBOM result. If Trivy's database remains unreachable, use an approved scanner/source that can produce a verifiable report; do not report a scan when only database setup ran.
- Review secret-scan candidates through authorized, redacted handling. Do not inspect or copy tagged secret values into reports.
- Replace invalid degraded-state evidence with a real authenticated dependency-outage/recovery browser run at desktop and mobile widths. Verify the dashboard shows the failing dependency, recovery, accessible error/retry behavior, and distinct screenshots.
- Complete keyboard-only and screen-reader acceptance on authenticated workflows; record failures and rerun after remediation.
- Obtain a controlled idle CPU/memory baseline and record host load, sampling duration, and per-service resource results.

**Exit gate:** All 43 Phase 01 mandatory criteria are `VERIFIED`; remote jobs ran on the target revision; branch policy is effective; secret/image scan evidence is available; browser/accessibility and controlled performance criteria pass.

### WP02 — Complete Phase 03 authentication and Phase 04 dashboard acceptance

**Prerequisites:** WP01; Phase 02 local API foundation confirmed in WP00.

- With authorized disposable accounts, finish Google/GitHub callback, linking, cancellation/error, and duplicate-email cases; have the owner confirm Google app identity, branding, and production callback configuration.
- Configure production-like SMTP and authenticated sender-domain settings in an approved test environment; verify registration, recovery, and invitation delivery plus failure handling.
- Reproduce expired action-token, `KC_RESTART`, multi-tab, and fresh-session recovery scenarios.
- Complete authenticated live-route acceptance for all current dashboard workspace pages, including loading, denied, error/retry, responsive, and real API states. Separate fixture-backed UI behavior from live identity/API evidence.
- Resolve Core legal publication inputs with the owner and qualified counsel: verified operator/contact/jurisdiction/subprocessor/retention facts, approved Privacy and Terms text, effective dates, publication approval, versioned server-side acceptance, and registration/social-flow tests. Until approved, keep public routes explicitly unpublished.
- Confirm production brand activation dependencies: approved public origin, live Keycloak theme activation, OAuth branding, and email rendering/delivery.

**Exit gate:** Phase 03/04 checklists are fully verified for the agreed deployment scope; all owner-controlled configuration is evidenced without exposing secrets; legal publication remains disabled unless formally approved.

### WP03 — Close Phase 05 connector and Phase 06/07 integration scope

**Prerequisites:** WP02.

- Verify the authorized Google Drive flow end-to-end: connect, token refresh, discovery, extraction, retries/failures, durable batches/manifests/checkpoints, and dashboard state.
- Run controlled live adapter checks for each connector the phase calls mandatory. Keep fixture-only adapters labeled as such.
- Measure representative bounded ingestion workloads and record source/data shape, limits, throughput, latency, resource use, and failure behavior.
- Re-run the Phase 06 single-host lifecycle and Phase 07 Bronze/Silver/quarantine/Gold local processing contracts on the WP00 baseline.
- Decide whether physical multi-host orchestration is in the accepted deployment scope. If required, run distinct-host lifecycle/failure/concurrency/recovery/S3/restore tests. If not required, document that scope exclusion and retain single-host-only claims.

**Exit gate:** Phase 05 mandatory connector matrix and workload gate pass; Phase 06 scope is explicit and its required tests pass; Phase 07 local processing integration passes without implying cloud-provider acceptance.

### WP04 — Complete Phase 08 cloud-storage lifecycle acceptance

**Prerequisites:** WP03; authorized isolated AWS S3 and Cloudflare R2 resources if both providers remain mandatory.

- Verify provider connection, scoped credentials, write/read/checksum, signed access, errors, cleanup, key rotation, default selection, migration, rollback, and old-object readability for each required provider.
- Inventory historical manifests, Silver checksums, Gold references, and previous RustFS data before any repair or migration. Do not rewrite or delete existing data without explicit authorization and a verified backup.
- Exercise full Bronze ingestion → Silver/Quarantine output → immutable Gold publication, manifest/checksum readback, commit ordering, partitioning, previews, and JSONL/CSV/Parquet exports.
- Complete browser direct/multipart upload, cancellation, interruption/retry, private bounded/streamed downloads, object browsing/details, and export flows with authenticated real API state.
- Test Core holds and provider-level object lock separately; never describe Core-only holds as WORM.
- Verify concurrent quota/hold/delete guards, retention execution, provider inventory reconciliation, orphan handling, and safe migration.
- Perform isolated backup/restore and failure injection. Define RTO/RPO and prove metadata/object consistency after restoration.
- Finish storage dashboard metrics/audit/accessibility/responsive evidence and phase-level security, tenant isolation, performance, and previous-phase regression checks.

**Exit gate:** Every mandatory Phase 08 checklist row is `VERIFIED`, historical object integrity is dispositioned, and restore/failure evidence is reproducible.

### WP05 — Finish Phase 10 monitoring acceptance

**Prerequisites:** WP04 for the linear audit sequence; authenticated OIDC test access.

- Re-run the authenticated 24-hour Loki logs query after the final timeout change.
- Verify workspace isolation, bounded latency, loading/error/retry states, and no leakage against real authenticated data.
- Update the Phase 10 checklist/report with the current browser session and exact result.

**Exit gate:** The authenticated logs item passes and all Phase 10 checklist rows remain verified on the WP00 baseline.

### WP06 — Complete Phase 11 notifications acceptance

**Prerequisites:** WP05.

- Generate a real domain event and trace it through outbox publication, recipient-scoped inbox materialization, unread/list APIs, and dashboard populated state.
- Verify authenticated SSE from browser through proxy and reconnect/invalidation behavior.
- Exercise tenant isolation, worker concurrency, failure/retry/dead-letter/manual recovery, and provider outage recovery.
- Verify event-emitter coverage for required event categories; implement only missing in-scope emitters.
- Complete authorized external channel delivery where required; verify secure unsubscribe, retention, escalation, maintenance windows, and provider delivery semantics.
- Run authenticated responsive/accessibility browser acceptance for inbox, rules, alerts, and escalation screens, and record load results.

**Exit gate:** Phase 11 checklist is fully verified with live event-to-inbox, SSE, isolation, recovery, retention, and required channel evidence.

### WP07 — Complete Phase 12 vector-indexing acceptance

**Prerequisites:** WP04; local provider/services available. External provider tests also require consented data and funded authorized credentials.

- Exercise hard worker termination, provider outage, partial upsert, cleanup failure, retry, cancellation, deleted-source retrieval, and scheduler concurrency.
- Complete bulk audit of migrated legacy document access policy and confirm no unauthorized points are searchable.
- Verify off-site snapshot retention and restore for PostgreSQL and Qdrant; record RTO/RPO and consistency checks.
- Run representative end-to-end indexing/retrieval/relevance/resource benchmarks at required sizes. Keep synthetic Qdrant-only throughput separate from full pipeline performance.
- If external embeddings remain mandatory, obtain owner-approved quota/credentials and reconcile reported tokens/cost with provider billing. If unavailable, keep this gate blocked.

**Exit gate:** Phase 12 mandatory retrieval, authorization, failure, disaster-recovery, provider, and scale criteria are verified or an owner-approved scope change is recorded.

### WP08 — Complete Phase 13 RAG acceptance

**Prerequisites:** WP07.

- Verify remote-object-store analytical query I/O with workspace/dataset authorization and checksum validation.
- Exercise stream cancellation, disconnect, provider/retrieval partial failure, retries, persistence, and recovery.
- Measure corpus-level reranking quality and retrieval relevance/latency at required corpus sizes.
- Obtain authorized external-provider success and billing reconciliation where required; otherwise retain an explicit external blocker.
- Re-run consent/egress, citation/abstention, access-revocation, and answer persistence acceptance.

**Exit gate:** Phase 13 failure/recovery, remote I/O, relevance/scale, consent, and provider requirements are verified for the agreed scope.

### WP09 — Complete Phase 14 visual-builder acceptance

**Prerequisites:** WP03 and WP08.

- Close the plain default Python 70% coverage gate with meaningful tests and run it against the WP00 baseline.
- Complete app-specific Orca/keyboard acceptance for graph editing and spoken success/error announcements in an authenticated real workspace.
- Resolve the recorded 12 browser failures; classify and disposition all skips/flakes, then rerun the cross-browser suite.
- Obtain successful authorized external-provider response/performance evidence if required; otherwise document the provider gate as blocked.
- Re-run persistence, run failure/cancellation, drafts, prompt/evaluation/model-comparison, responsive, Axe, type/lint/build checks.

**Exit gate:** Phase 14 acceptance checklist is fully verified; external/interactive limitations are not represented as passes.

### WP10 — Cross-cutting owner and external approvals

**Prerequisites:** WP00; may run in parallel with WP01–WP09.

- Assign an owner to GitHub billing/branch protection, OAuth client configuration, SMTP/domain, AWS/R2 resources, AI provider quota, and legal approvals.
- Record environment, allowed test data, cost limits, cleanup ownership, and authorization before any external test.
- Resolve legal and brand publication decisions described in WP02. Keep draft policies and unactivated themes clearly labeled.

**Exit gate:** Every required external prerequisite is either approved and tested with evidence or formally excluded from the staging scope by the authorized owner.

### WP11 — Satisfy Phase 15 hardening completion lock

**Prerequisites:** WP01–WP10, including all mandatory Phases 01–14 acceptance gates.

- Complete the full security review across authentication/session, RBAC/tenant isolation, application endpoints, secrets/data protection, AI/RAG, infrastructure, and supply chain. Keep runtime and tagged secret handling authorized and redacted.
- Meet the Phase 15 backend coverage target (85%) and frontend target (80%), plus the baseline repository gate.
- Complete dependency, secret, container, and SBOM scans; resolve all critical/high findings or document approved risk acceptance.
- Establish target infrastructure and measurable performance/load thresholds; profile API, DB/cache/workers, processing/storage, vector/RAG, and frontend against them.
- Complete fault/recovery, migration rollback, graceful shutdown, backup restoration, RTO/RPO, integration, responsive/accessibility, and full persisted workflow acceptance.
- Resolve the 12 reported cross-browser failures and all unexplained test skips/flakes.
- Update the Phase 15 checklist/report and overall tracker with exact commands, environment, outcomes, and remaining external blockers.

**Exit gate:** Every mandatory Phase 15 item is `VERIFIED`; no unresolved critical/high findings or mandatory blockers remain. If this gate cannot pass, Phase 16 remains blocked.

### WP12 — Implement and verify Phase 16 staging deployment

**Prerequisites:** WP11; WP10 owner/legal approvals for the intended staging scope.

- Define and review Terraform/Kubernetes (or approved deployment-target) architecture, network boundaries, service identities, external secret management, observability, backups, and rollback.
- Implement reproducible infrastructure and deployment automation without copying secrets into source or frontend configuration.
- Deploy to an authorized staging environment and verify migration sequencing, health/readiness, authenticated workflows, service connectivity, logs/metrics, and safe startup/recovery.
- Exercise rollback and restore in staging using non-destructive procedures; preserve persistent data and document any migration limitations.
- Run remote CI/CD and security gates against the exact release revision and record operator, environment, revision, artifacts, and outcomes.

**Exit gate:** Staging deployment and rollback are reproducible, secrets are externally managed, all services are healthy, and all required release checks pass on the deployed revision.

## Final release decision

At the end of WP12, reconcile the audit, trackers, checklists, and reports to one exact revision. Mark only evidence-backed requirements verified. Any unresolved mandatory owner/external dependency means the phase and overall release remain blocked; do not weaken thresholds or convert unavailable tests into passes.
