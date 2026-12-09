# Phase 10 implementation checklist

Status values: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED`,
`VERIFIED`. Only `VERIFIED` items count toward phase completion.

## Audit and foundations

| Requirement                                                            | Status   | Evidence                                                                                                                                        |
| ---------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Read repository guidance, observability ADRs, and Phase 01–09 evidence | VERIFIED | Repository audit and [Phase 10 completion report](PHASE_10_COMPLETION_REPORT.md).                                                               |
| Confirm existing telemetry and monitoring gaps                         | VERIFIED | [ADR-031](../architecture/decisions/ADR-031-phase-10-monitoring.md) records the gaps and adopted design.                                        |
| Preserve current service boundaries, internal networks, and volumes    | VERIFIED | The isolated `phase10-verification` stack ran without changing the original project; Redis recovery retained `phase10-verification_redis-data`. |

## Infrastructure and instrumentation

| Requirement                                                        | Status   | Evidence                                                                                                                                                 |
| ------------------------------------------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prometheus, Grafana, Loki, Tempo, Alertmanager, and OTel Collector | VERIFIED | Isolated stack health checks passed; Prometheus reported 12/12 targets up and Grafana exposed both provisioned dashboards.                               |
| PostgreSQL, Redis, host, and container exporters                   | VERIFIED | All 12 Prometheus scrape targets, including the four exporters, were up after recovery.                                                                  |
| Bounded-cardinality FastAPI and worker metrics                     | VERIFIED | Ten-sample workload runs emitted 19 Celery metric series, no workspace-specific labels, and remained below the 100-series limit.                         |
| FastAPI, database, Redis, HTTP, connector, and Celery traces       | VERIFIED | Instrumentation tests pass; live OTLP traces were ingested by the Collector and found in Tempo with workspace isolation verified.                        |
| Structured OTLP logs, redaction, and trace correlation             | VERIFIED | Telemetry tests pass; live OTLP logs were found in Loki and isolated by workspace.                                                                       |
| Monitoring outages do not block application work                   | VERIFIED | Bounded asynchronous export and failure-handling tests pass; backend failures are surfaced as monitoring errors rather than silently treated as healthy. |
| Grafana dashboards and Prometheus alert rules                      | VERIFIED | Both dashboards were provisioned; Prometheus configuration and 11 alert rules and Alertmanager configuration validated.                                  |

## APIs and dashboard

| Requirement                                                                                               | Status   | Evidence                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace-scoped pipeline, ingestion, processing, storage, and catalog statistics                         | VERIFIED | API tests and the PostgreSQL-backed cross-workspace acceptance test pass.                                                                                                                                           |
| Service health, stale telemetry, and infrastructure API                                                   | VERIFIED | Live platform service and infrastructure requests returned measured data; Prometheus-backed service status was covered by the live acceptance test.                                                                 |
| Secure logs, traces, alert history, and silencing APIs                                                    | IN_PROGRESS | Live acceptance queried Loki and Tempo and exercised Alertmanager actions. Focused API tests verify the current bounded 10-second Loki timeout and 503 behavior; the authenticated 24-hour query still needs runtime re-verification after the timeout change. |
| Platform-admin restriction for infrastructure telemetry                                                   | VERIFIED | PostgreSQL-backed RBAC acceptance verifies platform-admin access and denies unauthorized principals.                                                                                                                |
| Monitoring overview, services, infrastructure, pipelines, data operations, logs, traces, and alerts pages | IN_PROGRESS | Focused dashboard tests and four fixture-backed Playwright cases pass across Chromium and Firefox. Live OIDC verified the overview and several API routes; authenticated 24-hour logs still needs a post-timeout browser check. |
| Responsive, accessible UI with real loading, empty, stale, and error states                               | VERIFIED | Component and browser tests cover the implemented UI states; the remaining live-authenticated logs check is tracked separately below.                                                                                |

## Reliability, security, and verification

| Requirement                                                                  | Status      | Evidence                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Alert persistence, acknowledgement, deduplication, and recovery verification | VERIFIED    | PostgreSQL-backed acceptance verified persisted actions/audit records, live acknowledgment and silence lifecycle, and Redis alert resolution after recovery.                                                                                              |
| SLO definitions and error-budget reporting from measured telemetry           | VERIFIED    | Live SLO acceptance required at least 100 observed requests and non-null measured availability, error budget, and p95 latency.                                                                                                                            |
| Tenant isolation, RBAC, internal endpoint protection, and audit evidence     | VERIFIED    | PostgreSQL-backed acceptance exercised two workspaces and role restrictions; live logs and traces were not visible across workspaces.                                                                                                                     |
| Unit, API, integration, and frontend tests                                   | VERIFIED    | `make check` passed: 435 Python tests, 10 infrastructure skips, 70.03% coverage; 133 dashboard tests. Focused monitoring API tests: 6 passed; isolated PostgreSQL/telemetry/Alertmanager acceptance passed. |
| Isolated failure/recovery and end-to-end workflows                           | VERIFIED    | Stopping Redis caused the expected readiness failure and `CoreRedisUnavailable` alert; restarting it restored readiness, all 12 scrape targets, and resolved the alert without deleting its volume.                                                       |
| 10k, 100k, and 1m workload performance measurements                          | VERIFIED    | Ten samples per mode passed the p95, 3 GiB RSS, 5% instrumentation CPU-overhead, 100-series, and no-workspace-label thresholds; results are in the completion report.                                                                                     |
| Python, TypeScript, image, Compose, and configuration validation             | VERIFIED    | Ruff, formatting, Pyright, dashboard lint, Prettier, typecheck, tests, Docker image builds, and monitoring configuration validation passed. Repository-wide `make check` passed after final code changes. |
| Authenticated browser workflows against live OIDC                            | IN_PROGRESS | Local OIDC sign-in and onboarding succeeded; monitoring overview and summary/services/pipelines/traces/alerts returned live responses. The authenticated 24-hour logs page has not been rechecked after the final timeout change because the browser session expired and no E2E credentials are configured. |
| Phase 10 docs, architecture decision, and nine Mermaid flowchart pairs       | VERIFIED    | ADR-031, this checklist, the monitoring specification, completion report, tracker entry, and flowcharts 53–61 are present and indexed.                                                                                                                    |

## Completion lock

Phase 10 remains **IN_PROGRESS** until the authenticated 24-hour logs query
is rechecked in a browser after the final Loki timeout change. Repository-wide
quality gates and the other live monitoring workflows are verified; the
remaining gap is recorded in the [completion report](PHASE_10_COMPLETION_REPORT.md).
