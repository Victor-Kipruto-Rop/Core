# Master roadmap

## Objective

Deliver the DataOps and RAG platform in bounded phases while preserving the Phase 01 foundation.

## Sequence

1. Repository foundation
2. Domain backend
3. Authentication and tenancy
4. Dashboard
5. Universal connectors
6. Pipeline orchestration
7. Processing and quality
8. Cloud storage
9. Catalog and lineage
10. Monitoring
11. Notifications
12. Vector indexing
13. RAG engine
14. Visual builder
15. Security and reliability hardening
16. Deployment

## Status rules

Not started, In progress, Blocked, Implemented, Verified and Completed are the only tracker statuses. A phase is not Completed until acceptance criteria have been verified.

## Phase status

| Phase | Status | Evidence |
| --- | --- | --- |
| 05 Universal connectors | Implemented / externally blocked only by OAuth | Core implementation and PostgreSQL/MySQL/MongoDB/RustFS live Compose verification plus authenticated Keycloak browser login pass; only authorized Google Drive OAuth acceptance requires external credentials and an approved test account. |
| 06 Pipeline orchestration | Completed for accepted single-host scope | Celery thread workers launch bounded Dagster subprocesses. Live disposable bearer authentication, pipeline publish/run and successful Core state reconciliation pass in Compose. The isolated HTTP/API/Beat/Redis/worker/Dagster acceptance matrix includes retries, timeout, DLQ, backfill, webhook, cancellation and stale-run recovery. Multi-host execution remains explicitly out of scope. See [Phase 06 report](./PHASE_06_ORCHESTRATION.md). |
| 08 Cloud storage | Implemented / externally blocked | Live MinIO connection, upload, bounded authenticated read and checksum roundtrip pass. AWS S3/R2 credentials, full browser multipart/E2E, backup restore and external security acceptance remain open. See [Phase 08 report](./PHASE_08_COMPLETION_REPORT.md). |
