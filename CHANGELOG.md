# Changelog

All notable Phase 01 repository changes are documented in this file.

## Unreleased

- Established the uv and pnpm monorepos.
- Added FastAPI and Next.js foundations.
- Added PostgreSQL, Redis, MinIO and Qdrant Compose infrastructure.
- Added health checks, shared packages, tests and development automation.
- Added architecture decisions, flowcharts and implementation documentation.
- Made dependency readiness fail with HTTP 503 and verify PostgreSQL queries and Redis PING.
- Added request correlation validation, structured credential-redacted logs and standard API error responses.
- Added real-resource MinIO and Qdrant integration test flows and a dashboard degraded-readiness state.
- Consolidated frontend color tokens in the shared UI package and added frontend pre-commit checks.
