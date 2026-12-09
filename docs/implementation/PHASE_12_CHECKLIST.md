# Phase 12 verification checklist

Status on 2026-12-10: **IN_PROGRESS**. Only checked items have local evidence. The full Phase 12 request remains open.

| Capability | Status | Evidence or blocker |
|---|---|---|
| Workspace knowledge base create, list, read, edit, archive | IMPLEMENTED | API and PostgreSQL metadata; migration applied to live PostgreSQL; authenticated workflow pending. |
| Knowledge base deletion | IMPLEMENTED | Qdrant collection deletion followed by metadata deletion; failure recovery needs testing. |
| Existing storage object association and indexing request | IMPLEMENTED | Worker reads versioned storage metadata and checks SHA-256; live workflow pending. |
| PDF, DOCX and UTF-8 text, Markdown, HTML, CSV, JSON extraction | IMPLEMENTED | Bounded extractor; HTML block boundaries and scanned PDF OCR status have focused tests. Encoding detection, page provenance and tables remain incomplete. |
| Deterministic fixed-size chunking | VERIFIED | `test_vector_engine.py` checks source offsets, ordering and IDs. |
| OpenAI and Ollama embeddings | IMPLEMENTED | OpenAI credentials are not configured. Compose declares a pinned Ollama service, persistent model storage and isolated provider egress, but the approximately 1.95 GB image pull was stopped at about 395 MB; no host Ollama service is listening and no model/provider call is verified. External transmission requires storage object metadata `external_embedding_allowed=true`. |
| Qdrant cosine collection, upsert, count and search | VERIFIED | Temporary live collection: upsert, exact count, matching search score >0.99, and cleanup passed. Persistence after restart, recovery and relevance remain unverified. |
| Celery background indexing and progress | IMPLEMENTED | Durable job rows and chunk counts; live worker interruption and cancellation race need testing. |
| Reindex cancellation preserves prior vectors | IMPLEMENTED | Worker now removes only the attempted version and restores the last completed document status; focused live cancellation test remains pending. |
| Failed reindex cleanup and deleted-source retrieval gate | IMPLEMENTED | Worker attempts removal of unverified vectors/chunks; search excludes documents whose source storage metadata is deleted. New version commits before old-vector cleanup, with partial completion recorded if cleanup fails. Live failure and deletion workflows remain pending. |
| Qdrant collection outage handling | VERIFIED | Collection creation is attempted only after a 404; focused test passed in the 6-test vector engine suite. Live outage recovery remains open. |
| Workspace, document ACL and current-version search filters | VERIFIED | Live PostgreSQL/Qdrant acceptance passed for owner/grantee/stranger access, grant/revoke, ownerless legacy documents and cross-workspace denial. Member suspension/removal invalidation still needs acceptance. |
| Supported document extraction | IMPLEMENTED | PDF, DOCX, XLSX, PPTX, UTF-8 text, Markdown, HTML, CSV/TSV, JSON/NDJSON, XML and RTF paths exist with focused unit tests. Encoding detection, table extraction fidelity, page provenance and OCR remain gaps. |
| Fixed, recursive, token, heading and semantic chunking | IMPLEMENTED | Strategy and source-span tests pass; semantic grouping has only deterministic mocked-embedding coverage, not live model acceptance. |
| Embedding cache, quotas and usage tracking | IMPLEMENTED | Redis cache and monthly quota/estimated usage paths exist. Live cache/provider behavior, concurrent reservation/failure accounting, month-boundary behavior and provider-billed cost remain unverified. |
| Safe embedding-model migration | NOT_STARTED | No dual-index/rebuild-and-switch workflow; model changes require a separate knowledge base. |
| Incremental synchronization and scheduled reconciliation | IMPLEMENTED | 15-minute reconciliation, checksum comparison, stale-source cleanup and orphan-point scanning exist. Idempotency, retries, source updates and realistic-scale behavior remain unverified. |
| Index snapshots and recovery | VERIFIED | Qdrant v1.13.4 temporary collection snapshot → restore round-trip passed with point-count and returned-checksum validation. Off-site copies, retention and disaster recovery remain open. |
| Knowledge base list/details frontend | IMPLEMENTED | API-backed create, real file upload, storage-object commit, indexing request, job counts and search. Focused React test passes; live browser workflow remains pending. Embeddings/chunks/vector-index details tabs remain NOT_STARTED. |
| Embedding cache | IMPLEMENTED | Redis keys include provider, model, dimension and content SHA with a 7-day TTL. Live Redis/provider cache acceptance remains pending. |
| 1k–1m benchmark and production-stack/browser verification | NOT_STARTED | Refreshed API is healthy, worker is Celery-ready, scheduler has started, and PostgreSQL/Qdrant report healthy; live migration head is `8a13b5c7d9e1`. No restart-persistence evidence, authenticated browser screenshots or scale measurements are recorded. |

Phase completion: **not verified**. No percentage is assigned until the full requirement inventory and live evidence are available.
