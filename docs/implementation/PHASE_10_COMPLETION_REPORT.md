# Phase 10 completion report

**Status: INCOMPLETE (2026-12-09).**

Phase 10's monitoring services, instrumentation, APIs, dashboard, alert
workflows, and performance gates are implemented and have passed focused
isolated-stack verification. The local OIDC sign-in and authenticated
monitoring workflow passed, and repository-wide quality gates are green.
Completion remains blocked on rechecking the authenticated 24-hour logs page
after the Loki timeout was increased.

## Runtime and integration evidence

- The isolated Compose project `phase10-verification` ran the monitoring
  services without changing the original `data-platform` project or deleting
  volumes. Prometheus, Grafana, Loki, Tempo, Alertmanager, the OTel Collector,
  API, and readiness checks were exercised together.
- Prometheus reported **12/12 scrape targets up** after recovery. Both
  provisioned Grafana dashboards were present; Prometheus configuration and
  11 alert rules, Alertmanager configuration, and Compose syntax validated.
- The isolated PostgreSQL database was at Alembic revision
  `91f2a4b8c6d0` (head). The live RBAC/telemetry/SLO/Alertmanager acceptance
  passed: one test passed in 34.57 seconds. It checked two-workspace role
  boundaries, real OTLP logs in Loki, traces in Tempo, platform service and
  infrastructure queries, measured SLO values with at least 100 requests,
  alert acknowledgment, silence creation, and unsilencing.
- Controlled Redis failure caused the expected readiness failure and fired
  `CoreRedisUnavailable`; after Redis restarted, API readiness returned 200,
  all 12 Prometheus targets were up, and Prometheus and Alertmanager no longer
  reported the alert as active. The named volume
  `phase10-verification_redis-data` remained attached.
- The live acceptance exposed that Prometheus sample timestamps are numeric
  JSON values. Scalar parsing now accepts the Prometheus timestamp/value shape;
  a regression test verifies the platform service endpoint reports the API
  target as up.
- The default 24-hour Loki query initially returned in 3.81 seconds with a
  five-second bound, but later took approximately 8.1 seconds and the logs
  page returned 503. The workspace query timeout is now bounded at 10 seconds;
  a focused regression test verifies that bound. The rebuilt API is healthy,
  but the authenticated 24-hour browser query has not been rerun since the
  timeout change because the browser session expired and no E2E credentials
  are configured in this environment.

## Performance

The benchmark uses ten samples per mode at each record count. Acceptance
thresholds are instrumented p95 of 2/10/60 seconds for 10k/100k/1m records,
3,072 MiB peak RSS, at most 5% instrumentation CPU overhead, at most 100
Celery metric series, and no workspace-specific metric labels.

| Records | Baseline p95 | Instrumented p95 | Baseline median CPU | Instrumented median CPU | Metric CPU per task |    Peak RSS | Series |
| ------: | -----------: | ---------------: | ------------------: | ----------------------: | ------------------: | ----------: | -----: |
|     10k |     0.1154 s |         0.0853 s |            0.0662 s |                0.0664 s |            5.791 µs |   205.5 MiB |     19 |
|    100k |     0.6778 s |         0.7165 s |            0.5910 s |                0.6205 s |            5.413 µs |   295.3 MiB |     19 |
|      1m |    10.7841 s |        10.2094 s |            7.1560 s |                7.3945 s |            6.289 µs | 1,000.8 MiB |     19 |

All defined thresholds passed and no workspace-specific metric labels were
observed. The isolated metric-write CPU cost was below 0.01% of each
corresponding processing baseline. Whole-job wall-median deltas were -1.55%,
5.07%, and 2.58%; wall median is reported separately from the isolated CPU
overhead gate.

## Verification completed

- `uv run ruff check .` and `uv run ruff format --check .` passed.
- `uv run pyright` passed with zero errors.
- Dashboard lint, typecheck, 133 unit tests, and production build passed.
- Four monitoring Playwright cases passed across Chromium and Firefox. These
  cases use fixture-backed API responses.
- API and dashboard Docker image builds passed; Compose, Prometheus rules,
  Alertmanager configuration, and monitoring-specific formatting checks
  passed.
- Focused monitoring API tests passed (6 tests), and the live PostgreSQL,
  telemetry, and alert acceptance passed (1 test in 34.57 seconds). A second
  earlier acceptance after the five-second timeout adjustment passed (1 test
  in 25.29 seconds) with the default 24-hour log query; this predates the
  current 10-second bound.
- Live local OIDC sign-in reached the dashboard; workspace onboarding
  completed, and the monitoring overview plus summary, services, pipelines,
  traces, and alerts API routes returned success. The logs page still requires
  a fresh authenticated check after the final timeout adjustment.
- The final `make check` passed: Ruff, formatting, Pyright, dashboard lint,
  Prettier, typecheck, 435 Python tests with 10 infrastructure skips at
  70.03% coverage, and 133 dashboard tests.

## Remaining gates

1. **Authenticated 24-hour logs browser acceptance:** local OIDC sign-in and
   the other live monitoring workflows passed, but the browser session was
   lost after the API rebuild. No E2E credentials are configured to sign in
   again, so the 24-hour query after the 10-second timeout change remains
   unverified in a browser. The route's timeout and Loki-unavailable behavior
   are covered by focused API tests.

Keep Phase 10 **IN_PROGRESS** until the authenticated 24-hour logs query is
verified in the browser. The repository-wide quality gates are now green.

## Architecture and implementation records

- [Phase 10 checklist](PHASE_10_CHECKLIST.md)
- [Phase 10 monitoring specification](PHASE_10_MONITORING.md)
- [Implementation tracker](IMPLEMENTATION_TRACKER.md)
- [ADR-031: Phase 10 monitoring](../architecture/decisions/ADR-031-phase-10-monitoring.md)
- [Phase 10 flowcharts 53–61](../../flowcharts/README.md)
