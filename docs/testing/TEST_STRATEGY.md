# Phase 15 Test Strategy

**Status: IN_PROGRESS.** Coverage percentages are necessary gates, not proof of correctness.

## Test layers

| Layer | Purpose | Evidence standard |
|---|---|---|
| Unit | Deterministic business rules, validation, error paths and boundaries | Focused tests with explicit expected outcomes |
| API/component | Request/response contracts, forms, loading/error/retry states | Real app code with deterministic fixtures |
| Integration | Database, migrations, Redis, Qdrant, storage, providers and workers | Isolated real infrastructure; report unavailable dependencies explicitly |
| Browser/E2E | Authenticated user workflows, accessibility and responsive behavior | Real browser, persisted backend state, screenshots/logs where useful |
| Security regression | Authentication, authorization, tenant isolation, consent and input boundaries | Negative tests that fail closed and verify no unauthorized side effects |
| Resilience/performance | Failure/recovery, capacity and latency | Isolated target-like infrastructure and recorded resource/latency metrics |

## Required gates

- Backend line coverage: at least **85%**.
- Frontend coverage: at least **80%**.
- Critical authentication, authorization and data-isolation paths receive direct tests.
- No unexplained skips or flaky tests; external infrastructure skips must name the unavailable dependency.
- Integration tests use isolated services and persisted state; mocks must not stand in for acceptance of production paths.
- Run the repository's declared entry points and preserve lockfiles. Do not weaken tests or quality gates to obtain a pass.

## Current execution

Use `make check` for lint, formatting, type checking and the combined Python/frontend unit suites. Use `make test-integration`, `make test-e2e`, `make build`, and the documented service-specific scripts for additional gates when their infrastructure is available. Exact current outcomes belong in [the Phase 15 test report](../implementation/PHASE_15_TEST_REPORT.md) and [coverage report](./COVERAGE_REPORT.md).
