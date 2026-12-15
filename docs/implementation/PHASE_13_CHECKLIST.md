# Phase 13 RAG Engine Checklist

Status: IN PROGRESS — the local-provider browser workflow and populated restart passed; reliability, billing and scale acceptance remain open.

## Implemented

- [x] Add pinned LiteLLM and LlamaIndex Core dependencies.
- [x] Centralize async OpenAI/Ollama LLM calls, bound retries/timeouts/output, and prevent implicit external transmission.
- [x] Add an authenticated workspace retrieval endpoint requiring `datasets.read`.
- [x] Reuse the document ACL predicate across vector and relational retrieval.
- [x] Add PostgreSQL generated full-text vectors with a GIN index.
- [x] Combine Qdrant semantic and PostgreSQL keyword rankings with reciprocal-rank fusion.
- [x] Rerank authorized hybrid candidates locally with bounded BM25 blended with fused rank; focused ordering tests pass. Corpus-level relevance gain remains unmeasured.
- [x] Recheck candidate workspace, document grant, current completed version, and source-object deletion state in PostgreSQL before returning text.
- [x] Return chunk source identifiers and character offsets; audit retrieval metadata without storing the query.
- [x] Add focused tests for provider authorization, fusion ordering, duplicate knowledge-base IDs, and unauthorized external embeddings.
- [x] Persist workspace-owned conversations and retrieval runs; enforce owner-only conversation access.
- [x] Abstain when evidence is insufficient, require explicit external-LLM authorization, and reject invalid citations.
- [x] Add workspace-scoped analytical retrieval over verified Parquet snapshots using a bounded query shape and parameterized, read-only DuckDB execution.

## Acceptance still required

- [x] Apply migration `9b14d2c8a6f1` to the live database and run PostgreSQL/Qdrant retrieval acceptance for grant/revoke, cross-workspace denial, and membership suspend/reactivate/remove.
- [x] Implement conversation/retrieval-run persistence, evidence sufficiency, grounded generation, and citation validation.
- [x] Implement safe read-only analytical SQL retrieval with workspace and dataset authorization.
- [x] Connect the workspace dashboard to conversation creation/listing, selected knowledge bases, answer generation, and evidence/citation display.
- [x] Allow a bounded answer-specific proxy/client wait for local CPU inference; a 37-second Ollama request returned HTTP 200 and displayed its cited answer in the same browser view.
- [x] Verify the authenticated browser upload → indexing → retrieval → cited answer flow with a real local provider. A disposable account signed in, uploaded two synthetic sources to MinIO, indexed them with Ollama `all-minilm`, searched both, and received a validated cited answer from Ollama `qwen2.5:1.5b`. Screenshots are linked in the test report.
- [ ] Verify cancellation, partial failures, retries, and recovery around provider and retrieval work.
- [ ] Reconcile live LLM usage and cost. Local Ollama completion succeeded with reported input/output tokens; OpenAI still returned HTTP 429 `credit_balance_exhausted`. Provider billing reconciliation remains open.
- [ ] Benchmark throughput, latency distributions, resources, recall and relevance at representative sizes through 1m vectors. A 100k-point synthetic Qdrant-only microbenchmark is recorded in the Phase 12 report; full indexing, semantic relevance, detailed resource profiling and the 1m stage remain open.
- [x] Record populated-index and cited-answer restart persistence. A full-stack restart preserved two Qdrant points, the completed answer and its citation; both were reopened in the authenticated dashboard.

## 2026-12-13 evidence refresh

- [x] Run the focused Phase 13 backend suite: 40 passed, 1 live-infrastructure test skipped by its opt-in flag, 1 Pydantic warning.
- [x] Run the live PostgreSQL conversation-turn acceptance against the internal Core database: 1 passed in 19.04 seconds.
- [ ] Complete remote-object-store analytical query acceptance.
- [ ] Complete provider/retrieval fault, retry and streaming-recovery acceptance.
- [ ] Complete corpus-level reranking relevance and 1k–1m scale/relevance benchmarks.
- [ ] Reconcile external-provider billing and usage only with funded, authorized credentials.

## Verification snapshot

- Migration `c72a1e9b4d30` was applied to the live PostgreSQL database after `9b14d2c8a6f1`.
- Analytical query acceptance covers parameterized filters, schema field allowlisting, grouped aggregates, local Parquet checksum validation, and a live PostgreSQL route test that denies a mismatched workspace. The route test uses an in-memory Arrow-table adapter; a live remote-object-store query remains unverified.
- Combined Phase 13 verification: 23 passed in 44.21s across analytical, generation, provider, retrieval, and live persistence acceptance tests.
- Live persistence/route acceptance verifies persisted conversation/run behavior, evidence-based abstention, citation handling, owner isolation, denial of unauthorized external transmission, analytical aggregate results, and workspace scoping using test adapters; it does not establish real-provider generation or remote-object-store query behavior.
- Focused retrieval/provider tests: 14 passed with coverage disabled (the repository's global 70% coverage gate is not meaningful for this small targeted run).
- Ruff check/format and targeted Pyright: pass; Pyright reported 0 errors, 0 warnings.
- Alembic head and live database revision: `c72a1e9b4d30`; the generated search vector and GIN index are present, with no null search vectors.
- PostgreSQL/Qdrant acceptance: 1 passed in 23.10s against live services. It covers semantic and hybrid retrieval, ACL grant/revoke, legacy-document grants, cross-workspace denial, and membership suspension/reactivation/removal using a fixed test embedding.
- Current API image build and deployment passed. The restarted API is healthy at `/health/live`; OpenAPI includes conversation and analytical-query routes.
- Dashboard verification: the current full Vitest suite passed 148 tests; local production build includes `/w/[workspaceSlug]/rag`; typecheck and lint passed. Focused API-client coverage verifies workspace-scoped conversation/answer routes and separate consent payloads. The authenticated OIDC → MinIO upload → local Ollama indexing → hybrid retrieval → cited-answer flow completed and is captured in the Phase 12/13 reports. Populated vectors and the answer survived full-stack restart and were reopened in the dashboard. A fresh local provider smoke test also verified real embedding, owner/workspace-filtered Qdrant retrieval, and a cited-answer model call with actual Ollama token counts. OpenAI usage/cost reconciliation, streaming/fault recovery, remote-object-store analytical queries, corpus-level reranking quality, and scale/relevance benchmarks remain open.
- API image rebuilt and redeployed after the consent change; `/health/live` returned 200, and OpenAPI exposes the conversation routes and `external_llm_allowed` upload field.
- Local Ollama embedding and cited-answer browser flow, populated restart, and a bounded local lexical reranking pass are verified. OpenAI billing, remote-object-store analytical queries, streaming/fault recovery, corpus-level reranking quality, and scale/relevance benchmarks remain open.

Phase 12 remains in progress independently; see [Phase 12 checklist](PHASE_12_CHECKLIST.md).
