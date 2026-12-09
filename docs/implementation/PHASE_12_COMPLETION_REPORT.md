# Phase 12 completion report

Date: 2026-12-10. Status: **IN_PROGRESS**. The strict Phase 12 completion lock remains active; Phase 13 has not been started. Verified completion percentage for the entire request is **not established** because most mandatory workflows and performance/security gates have not been exercised. The phase is not accepted.

## Implemented in this slice

- Knowledge-base details now support real file selection and upload to a configured writable workspace storage connection, followed by an immediate indexing request. Supported types are validated by extension/MIME and upload size is bounded to 5 MiB. A focused React test verifies the upload-and-index sequence.
- Embedding vectors are cached in Redis with provider/model/dimension/content-specific keys and a 7-day TTL. Cache hits avoid provider calls; Redis outages or cache failures fall back to normal provider execution.
- Reindex cancellation now removes only the attempted vector version, preserving previously completed vectors; a provider or indexing failure restores the prior completed document status. Qdrant collection creation now requires an explicit 404 response.
- A failed indexing attempt now attempts to remove its unverified Qdrant vectors and PostgreSQL chunks. Search excludes indexed documents whose source storage object has been deleted. These recovery paths are implemented but need live verification.
- The HTML extractor now preserves block boundaries and omits script/style/template content. PDFs with pages and no extractable text return an OCR-required status. The focused vector engine suite passes 8 tests.
- Verified new document metadata now commits before old vector cleanup. A Qdrant cleanup failure records a partially completed job while the version gate keeps stale vectors out of retrieval. This ordering still needs live failure injection.
- Document-level ACLs now gate document listings, chunk reads and retrieval. The live acceptance test passes against PostgreSQL and Qdrant for owner/grantee/stranger access, grant/revoke updates, ownerless legacy documents and cross-workspace denial.
- Added the pinned `ollama/ollama:0.12.6` Compose service with persistent model storage. Ollama and worker containers are on a dedicated egress network in addition to the internal network. The approximately 1.95 GB image pull was stopped at about 395 MB; no Ollama container or model is available for a provider call.
- Added a regression test proving OpenAI embedding calls fail before any provider request when credentials are absent.

- PostgreSQL models for knowledge bases, indexed documents, versioned chunks and indexing jobs in `apps/api/src/platform_api/models/vector.py`; Alembic revision `7f12a3b4c5d6`, following the latest Phase 11 index revision.
- Workspace authorized `/api/v1/workspaces/{workspace_id}/knowledge-bases` CRUD, document listing, chunk preview, indexing request, job listing/retry/cancel and vector search in `api/v1/endpoints/knowledge_bases.py`.
- Existing storage-object checksum verification, bounded PDF/DOCX/TXT/Markdown/HTML/CSV/JSON extraction, deterministic fixed-size chunks, real OpenAI and Ollama HTTP embedding adapters, Qdrant cosine collection/upsert/count/search/delete, and a Celery indexing worker.
- Dashboard knowledge base list and detail pages in `apps/dashboard/src/features/knowledge/` with live API calls, creation form, stored-object indexing request, persisted job counts and search results. Navigation exposes the knowledge base entry to roles with `datasets.read`.
- Phase 12 Mermaid sources and Markdown previews (`flowcharts/63` through `71`), ADR-033, checklist, test report and implementation tracker.

## Verified evidence

- The local PostgreSQL database upgraded from `a6b7c8d9e0f1` through Phase 10/11 and Phase 12; the additive document-access migration `8a13b5c7d9e1` was applied and confirmed at the live database head.
- A temporary live Qdrant collection passed synthetic-vector upsert, exact count and search with score above 0.99; it was then deleted.
- The updated API container reached healthy status and served Phase 12 routes in OpenAPI. The updated worker registered `platform_api.tasks.vector_indexing.index_document`.
- Focused backend extraction/chunk tests: 4 passed. Focused dashboard workspace-access tests: 2 passed. Python Pyright: 0 errors; Ruff and Ruff format: passed. Dashboard lint, typecheck, Prettier and local production build: passed. API and worker container images: built. Docker Compose config: passed.
- Current focused checks: vector-engine and usage tests 21 passed; vector-engine regression suite 17 passed; knowledge-base detail tests 2 passed; dashboard lint/typecheck passed; repository Pyright 0 errors; live RBAC acceptance 1 passed. Compose config and `git diff --check` passed.
- Qdrant v1.13.4 snapshot round-trip passed on a uniquely named temporary collection: one synthetic point was snapshotted, restored with the returned checksum, and the exact point count remained one; the collection was removed afterward.
- After refreshing the rebuilt API, worker and scheduler, API `/health` returned healthy, Celery reported the worker ready, and Celery Beat started. PostgreSQL and Qdrant were healthy. The live Alembic head is `8a13b5c7d9e1`.

## Remaining blockers and limits

- OpenAI credentials are not configured. The Ollama image pull was stopped at about 395 MB of approximately 1.95 GB; no host Ollama service is listening, no model has been pulled and a real embedding/search provider call remains pending. External OpenAI transmission is denied unless the source storage object explicitly records `external_embedding_allowed=true`.
- The full authenticated browser upload → indexing → search workflow, live worker failure/cancellation tests, real-provider synchronization and quota evidence, safe model migration, full format-quality acceptance and permission suspension/removal behavior remain open.
- Snapshots and reconciliation are implemented but need live restore, source-change, stale/orphan, retry and realistic-scale acceptance.
- No 1k–1m indexing benchmarks, extraction/retrieval latency distributions, screenshots or restart persistence checks were recorded. No external embedding costs were incurred.
- `alembic check` reports pre-existing Dagster-owned tables and Phase 11 query indexes outside Core ORM metadata. It did not report Phase 12 table drift.
- The broad dashboard suite had 134 passes and three failures under concurrent build load; each affected area passed when rerun in isolation, with the auth test using a 15-second timeout. The broad host Python suite stalled during existing infrastructure tests and was stopped. See [test report](PHASE_12_TEST_REPORT.md).

The [checklist](PHASE_12_CHECKLIST.md) records capability status. Only items with actual evidence are VERIFIED.
