# Phase 13 RAG Engine Checklist

Status: IN PROGRESS — retrieval-only slice implemented; end-to-end RAG acceptance remains open.

## Implemented

- [x] Add pinned LiteLLM and LlamaIndex Core dependencies.
- [x] Centralize async OpenAI/Ollama LLM calls, bound retries/timeouts/output, and prevent implicit external transmission.
- [x] Add an authenticated workspace retrieval endpoint requiring `datasets.read`.
- [x] Reuse the document ACL predicate across vector and relational retrieval.
- [x] Add PostgreSQL generated full-text vectors with a GIN index.
- [x] Combine Qdrant semantic and PostgreSQL keyword rankings with reciprocal-rank fusion.
- [x] Recheck candidate workspace, document grant, current completed version, and source-object deletion state in PostgreSQL before returning text.
- [x] Return chunk source identifiers and character offsets; audit retrieval metadata without storing the query.
- [x] Add focused tests for provider authorization, fusion ordering, duplicate knowledge-base IDs, and unauthorized external embeddings.

## Acceptance still required

- [ ] Apply migration `9b14d2c8a6f1` to the live database and run PostgreSQL/Qdrant retrieval acceptance for grant/revoke and cross-workspace denial.
- [ ] Implement conversation/retrieval-run persistence, evidence sufficiency, grounded generation, and citation validation.
- [ ] Implement safe read-only analytical SQL retrieval with workspace and dataset authorization.
- [ ] Verify cancellation, partial failures, retries, and recovery around provider and retrieval work.
- [ ] Exercise authorized OpenAI credentials or a reachable Ollama model; verify actual provider errors, limits, authorization and usage behavior.
- [ ] Connect the dashboard to the real query API and verify the authenticated upload → indexing → retrieval → answer browser flow.
- [ ] Benchmark throughput, latency distributions, resources, recall and relevance at representative sizes through 1m vectors.
- [ ] Record restart persistence, full-stack health and browser screenshots.

## Verification snapshot

- Focused retrieval/provider tests: 8 passed with coverage disabled (the repository's global 70% coverage gate is not meaningful for this small targeted run).
- Ruff check/format and targeted Pyright: pass; Pyright reported 0 errors, 0 warnings.
- Alembic graph: `9b14d2c8a6f1` is the sole head; live database was at `8a13b5c7d9e1` before this migration.
- Live integration and migration application: pending final verification.

Phase 12 remains in progress independently; see [Phase 12 checklist](PHASE_12_CHECKLIST.md).
