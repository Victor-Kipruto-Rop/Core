# Phase 13 RAG Engine Test Report

## 2026-12-13 evidence refresh

- Focused Phase 13 backend suite: 40 passed, 1 live-integration test skipped under the opt-in flag, and 1 LiteLLM/Pydantic warning.
- Live PostgreSQL conversation-turn acceptance:
  `DATABASE_URL=postgresql+asyncpg://data_platform:<redacted>@172.18.0.3:5432/data_platform RUN_PHASE13_RAG_ACCEPTANCE=1 SMTP_HOST=mailpit uv run pytest --no-cov apps/api/tests/test_rag_generation_integration.py -q`
  — 1 passed in 19.04 seconds. The test persisted workspace-owned conversation/run evidence and rejected a bad citation through a live database transaction.
- The live test uses the disposable internal PostgreSQL network address and a redacted development credential; it does not expose a secret.
- Phase 13 remains incomplete for remote-object-store analytical I/O, external billing reconciliation, streaming/fault recovery, corpus relevance and 1k–1m scale acceptance.

## 2026-12-12 current-session verification

- Real local provider check: Ollama `all-minilm:latest` embedded synthetic text to 384 dimensions; Qdrant returned the expected source through workspace and owner filters (score 0.742). Redis served a repeat embedding from its seven-day cache.
- Real answer-provider check: Ollama `qwen2.5:1.5b` returned the synthetic fact `blue-482`, reporting 34 prompt tokens, 6 completion tokens and 14.6-second latency. The call used local Ollama with external-provider authorization disabled; no OpenAI request was made.
- Egress/fault check: with global OpenAI enabled but per-request content authorization false, generation returned `external_provider_not_authorized` before any provider request. Pointing local Ollama LLM/embedding URLs at an unavailable loopback port yielded retryable `provider_unavailable` for completion and `embedding_provider_failed` for embeddings.
- Live PostgreSQL/Qdrant/Redis integration rerun: 10 passed across RAG persistence/authorization, vector cache, model migration, RBAC, reconciliation, worker recovery, snapshot and quota/usage cases.
- Repository-wide Python suite: `SMTP_HOST=mailpit uv run pytest -q --no-cov` — 514 passed, 20 skipped. The opt-in live PostgreSQL/Qdrant/Redis acceptance tests ran separately and passed.
- Bounded Qdrant-only benchmark used 100,000 synthetic 384-dimensional points in 512-point batches: 83.05 seconds to index (1,204 points/s), 100 exact-vector searches with 54.22 ms p50, 75.51 ms p95 and 99.22 ms p99, and 100% exact-match recall@1. The temporary collection was deleted. Post-run Qdrant memory was 89 MiB and host available memory was 5.9 GiB; the 542 MiB cgroup high-water mark spans the container lifetime and is not benchmark-specific. This does not establish semantic relevance, full-pipeline throughput, or performance at 1m vectors.
- Validation: Ruff check and formatting passed; Pyright reported zero diagnostics. Dashboard lint, typecheck and Vitest passed (148 tests). Dashboard production build and Docker image builds for API, worker, scheduler and dashboard passed; Compose config and `git diff --check` passed.
- This does not close OpenAI billing reconciliation, external-provider quota/rate-limit billing behavior, remote-object-store analytical I/O, streaming cancellation/fault recovery for RAG generation, corpus-level reranking quality, or 1k–1m performance and relevance acceptance.

## 2026-12-12 local-provider follow-up

- A separate local BM25 pass now reranks only PostgreSQL-authorized hybrid candidates after reciprocal-rank fusion. Focused tests passed, and a live authenticated retrieval with the two synthetic documents returned the relevant waiver source first (normalized score 1.0) and the unrelated marker source second (0.344). Corpus-level relevance improvement remains unmeasured.
- The first CPU-based Ollama browser completion persisted successfully but exceeded the dashboard's 15-second proxy and 20-second client waits; the user initially saw a temporary error until reopening the conversation. The answer-specific proxy and client waits are now bounded at 175 and 180 seconds. After rebuilding the dashboard, a fresh authenticated hybrid question returned HTTP 200 in 37 seconds and displayed the cited answer and source on the same page without a reload. See [same-view cited answer](../../screenshots/phase13-local-answer-same-view-after-timeout-fix.png).
- The full authenticated browser flow completed: disposable-account OIDC sign-in, MinIO upload, local Ollama embedding/indexing, hybrid retrieval, and Ollama `qwen2.5:1.5b` answer generation. The persisted answer was `The violet waiver date is 2042-04-05 [f1ea03b0-6206-5357-9eed-995283055d41].`; the dashboard displayed the source and one retrieved evidence item. See [completed cited answer](../../screenshots/phase13-real-ollama-cited-answer-complete.png).
- `make restart` preserved the completed answer and both Qdrant points. API `/health/live` and dashboard root returned HTTP 200 after warm-up. The authenticated browser reopened the [answer after restart](../../screenshots/phase13-cited-answer-after-full-restart.png) and the [two-point vector index](../../screenshots/phase12-populated-index-after-full-restart.png). API startup briefly retried while PostgreSQL restarted; it recovered.
- Repository-wide `uv run pytest -q --no-cov` passed 514 tests, with 20 infrastructure-dependent skips. Pyright reported zero errors/warnings. The dashboard full suite passed 148 tests after one transient OIDC timeout under build load; production build, lint, typecheck and Prettier passed. The explicit 70% coverage gate remains unresolved when coverage is enabled.
- The authenticated dashboard retrieved both completed local-Ollama documents through the vector-index search panel. The RAG dashboard persisted an evidence-based abstention, and a retrieved unconsented document produced `external_provider_not_authorized` before the configured OpenAI completion call. An explicitly consented document reached OpenAI and returned HTTP 429 `credit_balance_exhausted`; these are captured in [abstention](../../screenshots/phase13-authenticated-abstention.png), [denial](../../screenshots/phase13-external-llm-denied.png), and [quota failure](../../screenshots/phase13-openai-credit-exhausted.png).
- Local Ollama `qwen2.5:1.5b` initially omitted a citation. A prompt example produced the exact citation marker in a direct provider call; the application prompt includes that example and citation validation remains fail closed. The subsequent browser answer included a validated citation.
- The live PostgreSQL/Qdrant reconciliation acceptance passed after adding a completed document with a missing point. The Qdrant version deletion filter was fixed after a real two-document indexing run exposed cross-document point deletion.

## 2026-12-12 verification update

- The full Compose stack restarted with volumes preserved. PostgreSQL counts were unchanged at 4 knowledge bases, 2 indexed documents, 0 indexed chunks, 0 conversations, and 0 retrieval runs; Qdrant retained 4 empty collections. API `/health/live` and the dashboard root returned HTTP 200 after warm-up. This does not verify populated-index, conversation, or answer persistence.
- The workspace query embedder now passes a typed embedding configuration to quota accounting. Provider URL guards reject non-HTTP schemes and embedded credentials before treating Ollama as a local endpoint; settings validation also rejects these URLs.
- The hybrid query Mermaid source and Markdown preview show the evidence, abstention, authorization, generation, citation, and persistence path. Local BM25 reranking is implemented and ordering-tested; corpus-level relevance remains unmeasured. Provider streaming cancellation remains open.
- Focused Phase 12/13 backend verification passed: `uv run pytest -q -o addopts='' apps/api/tests/test_rag_providers.py apps/api/tests/test_rag_retrieval.py apps/api/tests/test_rag_generation.py apps/api/tests/test_rag_analytical.py apps/api/tests/test_vector_engine.py` — 49 passed. `uv run pyright`, `uv run ruff check .`, `uv run ruff format --check .`, and `git diff --check` passed. Dashboard lint, typecheck, and Vitest passed with 147 tests.
- An authenticated disposable account created a workspace and local Ollama knowledge base, uploaded synthetic text through a healthy MinIO connection, and queued indexing. The worker reached embedding but no Ollama service was available. Using keyword retrieval, the dashboard created a conversation and persisted an evidence-based abstention. The turns route returned HTTP 200; see [authenticated abstention](../../screenshots/phase13-authenticated-abstention.png).
- Historical pre-provider-availability snapshot: a second full-stack restart preserved the conversation and run (PostgreSQL counts 1/1), and the authenticated browser reopened the abstention and uploaded source. See [answer after restart](../../screenshots/phase13-abstention-after-restart.png). At that time Qdrant had no vectors; the later populated-index and cited-answer acceptance above supersedes this limitation.
- Repository-wide `uv run pytest -q` reached 509 passed and 20 skipped, but failed two shared-config default tests (which pass 15/15 when run alone) and the 70% coverage gate (66% measured). `pnpm build` passed and includes the RAG route.

## Focused unit verification

- Command: `SMTP_HOST=mailpit uv run pytest --no-cov apps/api/tests/test_rag_retrieval.py apps/api/tests/test_rag_providers.py -q`
- Result: 14 passed.
- Current combined verification: `SMTP_HOST=mailpit RUN_PHASE13_RAG_ACCEPTANCE=1 POSTGRES_HOST=172.18.0.6 uv run pytest --no-cov apps/api/tests/test_rag_analytical.py apps/api/tests/test_rag_generation.py apps/api/tests/test_rag_providers.py apps/api/tests/test_rag_retrieval.py apps/api/tests/test_rag_generation_integration.py -q -o addopts='' -p no:cacheprovider` — 23 passed in 44.21s.
- The analytical tests verify bound values, schema allowlisting, grouping/aggregates, rejection of raw SQL input, local Parquet checksum validation, and workspace-scoped live route behavior. The live route test substitutes an in-memory Arrow table; remote object-store I/O is not live-verified.
- Ruff check and format passed; targeted Pyright reports 0 errors and 0 warnings for the Phase 13 implementation and focused tests.
- Current API image build passed; the API was redeployed, reached healthy status, and `/health/live` returned 200. OpenAPI includes the conversation and analytical-query routes.
- Dashboard implementation verification at that time: full Vitest suite passed (145 tests); production build includes `/w/[workspaceSlug]/rag`; dashboard TypeScript, ESLint, and Prettier checks passed. Focused API-client coverage verifies workspace-scoped conversation/answer routes and separate consent payloads. The direct storage-upload API test passed with independent default-off embedding and LLM consent persisted in object metadata.
- API image rebuilt and redeployed after the consent change. The container became healthy, `/health/live` returned 200, and OpenAPI confirmed conversation endpoints plus the `external_llm_allowed` upload field.

## PostgreSQL and Qdrant integration

- The live database is at Alembic revision `c72a1e9b4d30`; the generated search vector and GIN index are present, with no null search vectors. The additive conversation/run schema migration `c72a1e9b4d30` is applied.
- The opt-in `test_document_grants_gate_listing_chunks_and_live_vector_search` acceptance test passed against live PostgreSQL and Qdrant: 1 passed in 23.10s.
- The integration test used live PostgreSQL and Qdrant with a deterministic test embedding adapter. It exercised semantic and hybrid retrieval, grant/revoke, legacy-document grants, cross-workspace denial, and membership suspension/reactivation/removal. Suspended and removed members received `403` for document listing, vector search and hybrid retrieval.
- The current API image was deployed to Compose and reached healthy status, `/health/live` returned 200, and `/openapi.json` contains the retrieval, conversation, and analytical-query routes.
- The live Phase 13 conversation/answer/analytical route acceptance passed as part of the 23-test combined run. PostgreSQL persistence and workspace-scoped query routing were live; embeddings, answer completion, and dataset loading used deterministic test adapters.

## Remaining live acceptance

- OpenAI embedding and generation billing acceptance remains blocked by HTTP 429 `credit_balance_exhausted`; the user chose to leave that gate blocked. Local Ollama embedding and grounded generation succeeded, but its token estimates do not establish external provider billing accuracy.
- The dashboard exposes authenticated conversation creation, knowledge-base selection, answer submission, and persisted evidence/citations. The live browser flow and populated restart passed with synthetic sources and local Ollama; the answer-specific timeout change returned HTTP 200 in the same browser view in 37 seconds.
- Remote-object-store analytical query acceptance, streaming cancellation and RAG generation/retrieval fault recovery, corpus-level reranking quality, off-site disaster recovery, and scale/relevance benchmarks remain outstanding. Phase 12 worker partial-batch retry and cancellation tests passed in the current live integration rerun.
