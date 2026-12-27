# Phase 15 Coverage Report

**Status: IN_PROGRESS.**

## Required thresholds

| Area | Required | Baseline | Status |
|---|---:|---:|---|
| Backend | 85% | 65.82% (550 passed, 25 skipped; current repository gate is 70%) | IN_PROGRESS |
| Frontend | 80% | 38.79% statements/lines, 64.92% branches, 44.95% functions | IN_PROGRESS |

Coverage thresholds do not replace meaningful tests for authentication, authorization, tenant isolation, critical integrations, error handling, and recovery.

## Measurement procedure

- Backend: run the repository's pytest configuration, which enables coverage and enforces the current repository threshold.
- Frontend: run `pnpm --filter @platform/dashboard run test:coverage --reporter=dot --maxWorkers=1 --testTimeout=15000` with the pinned V8 provider and configured source-file inclusion.
- Record branch/line measurement definitions, exclusions, test count, skipped tests, exact command, and output for each result.
- Keep coverage artifacts reproducible and do not claim a threshold from a different branch or historical report.

The dashboard unit suite passed 159 tests across 37 files under coverage instrumentation. Frontend coverage is 38.79%, below its 80% target. The aggregate `make check` run fails its current Python coverage gate at 65.82%. Both must be raised to at least 80%/85%, respectively, with meaningful tests before Phase 15 can pass.
