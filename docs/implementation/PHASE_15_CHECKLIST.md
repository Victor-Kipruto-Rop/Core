# Phase 15 Hardening Checklist

**Status: IN_PROGRESS. No mandatory Phase 15 completion gate is VERIFIED.**

Use only `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED`, and `VERIFIED`. `IMPLEMENTED` does not count toward acceptance. Record reproducible evidence for every `VERIFIED` item. Phase 16 remains blocked until all mandatory gates are verified.

## Pre-implementation audit

| Requirement | Status | Evidence / blocker |
|---|---|---|
| Read repository guidance and relevant architecture decisions | VERIFIED | `AGENTS.md`, Phase 15 specification, security ADRs and authentication/RBAC architecture references were reviewed. |
| Review Phase 01–14 completion reports and current worktree | IN_PROGRESS | Prior-phase reports and tracker were inspected; a complete phase-by-phase evidence reconciliation remains open. Worktree is already mixed/dirty and must be preserved. |
| Identify incomplete integrations, security, performance, tests, dependencies, and duplicate/unused code | IN_PROGRESS | Prior-phase blockers and security review limits are recorded; a full inventory remains open. |
| Establish security and performance baselines | IN_PROGRESS | Read-only security review found no vulnerabilities in reviewed changes; broader runtime and performance baselines remain pending. |

## Security hardening

| Area | Required verification | Status |
|---|---|---|
| Authentication/session | OIDC/social/password/MFA flows; JWT claims; expiry/revocation/refresh; fixation/hijacking/bypass/enumeration; rate limiting; cookies; CSRF | NOT_STARTED |
| Authorization/isolation | Every protected endpoint; RBAC, membership, resource/API-key/service-account permissions; escalation/IDOR; DB/storage/vector/cache tenant boundaries; revocation | NOT_STARTED |
| Application security | OWASP Top 10; SQLi/XSS/SSRF/command injection/path traversal/uploads/redirects/mass assignment; CSP/headers/CORS/size limits/rate limits/errors | NOT_STARTED |
| Secrets/data protection | Environment variables and repository history; encryption/key management/rotation; transport/storage encryption; masking/redaction; retention/deletion; backups; signed URL expiry | BLOCKED |
| AI/RAG security | Direct/indirect prompt injection; permission-filtered retrieval; read-only SQL; external transmission consent; quotas/context/cost; citations/rendering/cache invalidation; arbitrary execution | NOT_STARTED |
| Infrastructure security | Python/JS/image/SBOM/secret scans; exposed ports; internal access; non-root/resource limits; PostgreSQL/Redis/Qdrant/monitoring; network isolation and secure defaults | IN_PROGRESS |
| Scoped review result | Reviewed changes only; no vulnerabilities found. Runtime configuration, live boundaries and tagged `.env`/credentials were excluded. | VERIFIED |
| JavaScript production dependency audit | Initial audit found 44 advisories (3 critical, 19 high, 20 moderate, 2 low); patched Next.js/PostCSS/Sharp; final `pnpm audit --prod` reported no known vulnerabilities. | VERIFIED |
| Python dependency audit | Initial scan found 51 rows; compatible dependency updates were locked, synced, and deployed. Final `uvx --from pip-audit==2.10.1 pip-audit --local` reports no known vulnerabilities. | VERIFIED |
| Protected secret inventory | Do not inspect tagged `.env`; complete only through authorized CI scanning and owner/operator confirmation. | BLOCKED |
| Local scanner availability | `syft`, `trivy`, `grype`, `pip-audit`, `bandit`, and `semgrep` were not available locally; CI scans remain pending. | BLOCKED |

## Testing

| Requirement | Status | Evidence / blocker |
|---|---|---|
| Backend coverage at least 85% | IN_PROGRESS | 65.82% (550 passed, 25 skipped); current repository gate is 70%, and the Phase 15 target is 85%. |
| Frontend coverage at least 80% | IN_PROGRESS | 38.79% statements/lines, 64.92% branches, 44.95% functions across 159 tests/37 files. |
| Critical auth, authorization, isolation and integration paths | IN_PROGRESS | Existing tests are present; complete coverage and real isolated service acceptance are not audited. |
| Flaky/skipped tests, deterministic fixtures and isolated environments | IN_PROGRESS | Current suite has infrastructure-gated skips; unexplained skips/flakes still require disposition. |
| Backend, frontend, API/database/migration, worker, browser, regression and contract suites | IN_PROGRESS | See the test report; full end-to-end Phase 01–14 acceptance remains open. |

## Performance and scalability

| Requirement | Status | Evidence / blocker |
|---|---|---|
| Profile API/database/cache/workers, processing/storage, vector/RAG and frontend | NOT_STARTED | Phase 15 profiling evidence is not yet available. |
| Establish target infrastructure and measurable P50/P95/P99/throughput/error/resource thresholds | NOT_STARTED | The specification requires thresholds derived from target infrastructure and baseline; the target environment is not yet defined. |
| Dataset workloads: 10k, 100k, 1m and (if available) 10m records | NOT_STARTED | Infrastructure and workload evidence pending. |
| Concurrency: 10, 50, 100, 500 and (if available) 1,000 users | NOT_STARTED | Infrastructure and workload evidence pending. |
| Concurrent ingestion/pipelines/uploads/storage/vector/AI/notifications/monitoring workloads | NOT_STARTED | Provider-cost and isolated-infrastructure authorization must be respected. |
| Capacity, saturation, memory bounds, retrieval quality and Core Web Vitals | NOT_STARTED | No Phase 15 measurements recorded. |

## Reliability, recovery, accessibility, and integration

| Requirement | Status | Evidence / blocker |
|---|---|---|
| Database, cloud storage, Qdrant, configuration and credential backup/restore | NOT_STARTED | No Phase 15 restore evidence recorded. |
| Migration rollback, worker restart, interrupted jobs, idempotency, DLQ and graceful shutdown | NOT_STARTED | Isolated failure/recovery matrix pending. |
| Controlled dependency, worker, network, disk, memory, provider and monitoring failures | NOT_STARTED | Must use isolated infrastructure; production fault injection is out of scope. |
| Define and measure RTO/RPO; document disaster recovery | NOT_STARTED | Target objectives and restore evidence pending. |
| Audit every dashboard/auth/onboarding/public page; responsive layouts, themes, contrast, keyboard and screen readers; WCAG 2.2 AA | NOT_STARTED | Existing Phase 14 keyboard/Axe evidence does not establish full platform acceptance. |
| Verify all Phase 01–14 services and the complete persisted-data workflow | BLOCKED | Prior phases remain unaccepted; credentials, quota, runtime configuration and service acceptance are incomplete. |

## CI, build, and documentation

| Requirement | Status | Evidence / blocker |
|---|---|---|
| Mandatory CI lint/format/type/test/integration/E2E/migration/security/coverage/build gates | IN_PROGRESS | Existing workflows are present; complete enforced gate evidence remains pending. |
| Lockfiles, configuration, migrations, production frontend and all container images | IN_PROGRESS | Repository `make check` is being rerun; production build/Compose image verification remains pending. |
| All services healthy and frontend/backend/workers integrated | BLOCKED | Full-stack Phase 15 acceptance not yet performed. |
| Browser acceptance and real-flow recovery | IN_PROGRESS | Initial fresh-server cross-browser run: 72 passed, 12 failed, 36 skipped. The 2026-12-15 follow-up fixed data-source, notification, readiness and model-comparison fixtures plus the command-search label. Current-source production-build invitation onboarding passed in Chromium/Firefox. The final configured full production-build browser run had 87 passed, 1 failed, 40 skipped across 128 cases. The isolated outage test now skips without explicit opt-in/credentials. A reproducible Firefox invitation-page Axe crash and live authenticated acceptance remain open; see the test report. |
| Required Phase 15 reports, security/testing/performance docs, runbooks and Mermaid diagrams | IN_PROGRESS | Initial phase reports exist; supporting evidence artifacts remain to be completed. |
| Completion lock and tracker updated with exact results | IN_PROGRESS | Keep this phase incomplete until each mandatory gate is VERIFIED. |

## Strict completion lock

Do not mark Phase 15 complete unless every mandatory requirement above is `VERIFIED`, no critical/high security or defect findings remain unresolved, all tests/coverage/performance/load/recovery/backup/accessibility/build/integration/CI gates pass, and the tracker and documentation contain exact evidence. Mark inaccessible infrastructure and provider checks `BLOCKED`; do not weaken controls or fabricate results.
