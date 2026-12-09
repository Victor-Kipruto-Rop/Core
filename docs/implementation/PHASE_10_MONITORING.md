# Phase 10: Monitoring and observability

## Objective

Provide operational monitoring for Core services and workspace data operations
using real application activity. Keep platform infrastructure telemetry
separate from workspace-scoped records. Monitoring failures must not block
ingestion, processing, or pipeline execution.

## Scope

- Prometheus, Grafana, OpenTelemetry Collector, Loki, Tempo, Alertmanager, and
  service exporters, integrated through the existing Compose networks.
- Bounded-cardinality metrics, correlated structured logs, and distributed
  traces across the API and background work.
- Authorized monitoring APIs and workspace-scoped dashboard views. Raw
  infrastructure telemetry is platform-admin-only.
- Health and alert states must distinguish unavailable or stale telemetry from
  healthy service state.
- Versioned dashboards, alerts, retention, security, and operational
  documentation.

## Architecture and prerequisites

- [ADR-007: Observability Strategy](../architecture/decisions/ADR-007-observability-strategy.md)
- [ADR-004: Local Development Infrastructure](../architecture/decisions/ADR-004-local-development-infrastructure.md)
- Phase 01–09 foundations: structured logs and correlation IDs, PostgreSQL
  operational records, Redis/Celery, connector ingestion, orchestration,
  processing, storage, RBAC, and catalog data.

## Verification gates

Validate telemetry configurations and alert rules, run focused backend and
dashboard tests, verify tenant isolation and platform-admin restrictions, then
exercise the complete stack in an isolated Compose project. Measure 10k, 100k,
and 1m-record workloads and report actual latency, cardinality, resource use,
and instrumentation overhead.

## Status

**IN_PROGRESS** — the monitoring stack and database migration were exercised
in an isolated Compose project. The live PostgreSQL/RBAC, OTLP log and trace,
measured SLO, Alertmanager lifecycle, and Redis failure/recovery acceptance
passed. The 10k/100k/1m performance thresholds passed. Local OIDC sign-in,
workspace onboarding, and the live monitoring overview and API routes for
summary, services, pipelines, traces, and alerts also passed. Repository-wide
`make check` is green: 435 Python tests, 10 infrastructure skips, 70.03%
coverage, and 133 dashboard tests, with lint, formatting, and type checks
passing.

The authenticated 24-hour logs page still needs a browser recheck after the
Loki query timeout was raised to a bounded 10 seconds: the API container is
healthy and focused tests verify the bound and unavailable-backend behavior,
but the browser session expired and no E2E credentials are configured. Keep
Phase 10 incomplete until that final live check is captured. See the
[Phase 10 checklist](PHASE_10_CHECKLIST.md), [completion report](PHASE_10_COMPLETION_REPORT.md),
and [implementation tracker](IMPLEMENTATION_TRACKER.md).
