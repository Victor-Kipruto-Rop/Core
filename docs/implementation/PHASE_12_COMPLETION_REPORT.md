# Phase 12 completion report

Date: 2026-12-12. Status: **IN_PROGRESS**. Verified completion percentage for the entire request is **not established** because scale, disaster recovery and several fault gates remain open. The phase is not accepted.

Latest 2026-12-12 evidence: local Ollama `all-minilm` indexed two uploaded synthetic documents, authenticated vector search returned both, and a full-stack restart preserved their Qdrant points and a Phase 13 cited answer. A cross-document Qdrant deletion bug was found and fixed; retry rebuilt the missing point, and reconciliation removed the stale PostgreSQL chunk. The live reconciliation acceptance and deletion-filter regression test pass. OpenAI remains quota exhausted. See the current checklist and test report for screenshots and remaining gates. The earlier update below records the initial failed-provider state before this acceptance.

On 2026-12-13, subsequent Phase 14 and Phase 11 migrations advanced the persistent Compose database to `7a11b2c3d4e5`; the current API image is deployed. This later state does not change Phase 12's open retrieval, provider, recovery, and scale acceptance gates.

2026-12-12 update: A disposable account completed authenticated workspace onboarding, created an Ollama knowledge base and healthy local MinIO connection, uploaded synthetic text, and queued indexing. A missing worker `CREDENTIAL_ENCRYPTION_KEY` caused the first attempt to fail at storage; the Compose setting was added, and a retry reached embedding. Ollama image downloads failed with network resets, while the configured OpenAI credential remains quota exhausted, so no real-model vectors or search result were produced. A second full-stack restart preserved the uploaded source and a Phase 13 abstention run; Qdrant collections remain empty. The phase is still not accepted. See the current checklist and test report for exact evidence and screenshots.

## Implemented in this slice

- Knowledge-base details now support real file selection and upload to a configured writable workspace storage connection, followed by an immediate indexing request. Supported types are validated by extension/MIME and upload size is bounded to 5 MiB. A focused React test verifies the upload-and-index sequence.
- Embedding vectors are cached in Redis with provider/model/dimension/content-specific keys and a 7-day TTL. Cache hits avoid provider calls; Redis outages or cache failures fall back to normal provider execution.
- Reindex cancellation now removes only the attempted vector version, preserving previously completed vectors; a provider or indexing failure restores the prior completed document status. Qdrant collection creation now requires an explicit 404 response.
- A failed indexing attempt now attempts to remove its unverified Qdrant vectors and PostgreSQL chunks. Live PostgreSQL/Qdrant fault injection verifies cleanup after a partial upsert and successful retry. The failure handler captures stable collection/document identifiers before rollback, avoiding expired ORM attributes during recovery. Deleted-source retrieval and cleanup-failure fault injection remain open.
- The HTML extractor now preserves block boundaries and omits script/style/template content. PDFs with pages and no extractable text return an OCR-required status. The focused vector engine suite passes 8 tests.
- Verified new document metadata now commits before old vector cleanup. A Qdrant cleanup failure records a partially completed job while the version gate keeps stale vectors out of retrieval. This ordering still needs live failure injection.
- Document-level ACLs now gate document listings, chunk reads and retrieval. Live PostgreSQL/Qdrant acceptance covers owner/grantee/stranger access, grant/revoke, ownerless legacy documents, cross-workspace denial, and membership suspension/reactivation/removal. Suspended and removed members are denied document listing, vector search and hybrid retrieval; an existing grant remains usable after reactivation.
- Ollama is an opt-in Compose profile and remains stopped per request. OpenAI configuration is present in the ignored local `.env`; a synthetic-only request reached OpenAI but returned HTTP 429 `insufficient_quota` / `credit_balance_exhausted`, so no successful embedding or search is verified. The embedding adapter now classifies OpenAI quota exhaustion separately from other rate limits.
- Added a regression test proving OpenAI embedding calls fail before any provider request when credentials are absent.

- PostgreSQL models for knowledge bases, indexed documents, versioned chunks and indexing jobs in `apps/api/src/platform_api/models/vector.py`; Alembic revision `7f12a3b4c5d6`, following the latest Phase 11 index revision.
- Workspace authorized `/api/v1/workspaces/{workspace_id}/knowledge-bases` CRUD, document listing, chunk preview, indexing request, job listing/retry/cancel and vector search in `api/v1/endpoints/knowledge_bases.py`.
- Existing storage-object checksum verification, bounded PDF/DOCX/TXT/Markdown/HTML/CSV/JSON extraction, deterministic fixed-size chunks, real OpenAI and Ollama HTTP embedding adapters, Qdrant cosine collection/upsert/count/search/delete, and a Celery indexing worker.
- Dashboard knowledge base list and detail pages in `apps/dashboard/src/features/knowledge/` with live API calls, creation form, stored-object indexing request, persisted job counts and search results. Navigation exposes the knowledge base entry to roles with `datasets.read`.
- Phase 12 Mermaid sources and Markdown previews (`flowcharts/63` through `71`), ADR-033, checklist, test report and implementation tracker.

## Verified evidence

- The local PostgreSQL database was upgraded through Phase 12 and Phase 13 chunk search at revision `d9e8f7a6b5c4`; it has since advanced to `7a11b2c3d4e5` as noted above.
- A temporary live Qdrant collection passed synthetic-vector upsert, exact count and search with score above 0.99; it was then deleted.
- The updated API container reached healthy status and served Phase 12 routes in OpenAPI. The updated worker registered `platform_api.tasks.vector_indexing.index_document`.
- Focused backend extraction/chunk tests: 4 passed. Focused dashboard workspace-access tests: 2 passed. Python Pyright: 0 errors; Ruff and Ruff format: passed. Dashboard lint, typecheck, Prettier and local production build: passed. API and worker container images: built. Docker Compose config: passed.
- Current focused checks: combined vector, usage, live RBAC, populated snapshot, reconciliation, worker-recovery, quota and Redis cache acceptance passed 33/33. Ruff check/format, targeted Pyright, Compose config and `git diff --check` passed. Knowledge-base detail tests, dashboard lint/typecheck, and worker image build were previously verified.
- Qdrant v1.13.4 snapshot/restore acceptance passed on a temporary collection with 1,000 synthetic points. Restore supplied the snapshot checksum and verified exact point count and point IDs; the temporary collection was removed.
- After refreshing the API during the Phase 13 verification, API `/health` returned healthy. PostgreSQL and Qdrant were healthy; the Alembic head at that time was `9b14d2c8a6f1`, later advanced as noted above.
- In the authenticated browser, a synthetic document upload returned `201 Created` and the indexing request returned `202 Accepted`. The worker reached OpenAI, but the job failed with 0/1 chunks on HTTP 429 quota exhaustion. The flow has not reached successful search and no successful-flow screenshot was captured.

## Remaining blockers and limits

- OpenAI returned `insufficient_quota` / `credit_balance_exhausted`; successful live embedding/search and provider billing evidence remain blocked until credits/quota are available. Ollama was intentionally not started. External OpenAI transmission is denied unless the source storage object explicitly records `external_embedding_allowed=true`.
- Successful authenticated browser upload → indexing → search evidence and screenshots, real-provider synchronization and migration, hard worker-process/provider-failure recovery, Qdrant/database cleanup-failure injection, full format-quality acceptance and a bulk migrated-legacy access-policy audit remain open.
- Reconciliation acceptance now verifies checksum-change scheduling, stale-pending retry, idempotent repeat runs, deleted-source cleanup and stale/orphan deletion across a 1,000-point scan; the 15-minute Beat schedule is asserted. Concurrent scheduler races and 1k–1m performance remain open. Off-site snapshots, retention and disaster recovery remain open.
- No 1k–1m indexing benchmarks, extraction/retrieval latency distributions, successful-flow screenshots or restart persistence checks were recorded. Provider-billed cost has not been reconciled.
- The historical schema check did not report Phase 12 table drift. Dagster-owned storage tables are now excluded from Core schema comparison, and Phase 11 query indexes are declared in ORM metadata; the current persistent database `alembic check` reports no new operations.
- The broad dashboard suite had 134 passes and three failures under concurrent build load; each affected area passed when rerun in isolation, with the auth test using a 15-second timeout. The broad host Python suite stalled during existing infrastructure tests and was stopped. See [test report](PHASE_12_TEST_REPORT.md).

The [checklist](PHASE_12_CHECKLIST.md) records capability status. Only items with actual evidence are VERIFIED.
