# Phase 12 test report

## 2026-12-12 populated local-provider acceptance

- Fresh acceptance in this session used the running local Ollama models. `all-minilm:latest` produced a 384-dimensional vector; a workspace- and owner-filtered Qdrant search returned the expected synthetic source (score 0.742). Redis served the repeated embedding from its seven-day cache. `qwen2.5:1.5b` returned the requested synthetic fact with 34 input tokens, 6 output tokens and 14.6-second latency while `RAG_LLM_EXTERNAL_AUTHORIZED` was false in the call configuration.
- An unavailable local embedding endpoint failed explicitly with `embedding_provider_failed`; the existing opt-in live recovery tests separately verified partial-upsert cleanup, retry and cancellation behavior.
- Live integration rerun against PostgreSQL, Qdrant and Redis: 10 passed across grounded-answer persistence, Redis cache, model migration, RBAC, reconciliation, recovery, snapshots and usage/quota accounting. All data/vector fixtures were temporary; the live-provider probe removed its temporary Qdrant collection.
- Repository-wide Python suite: `SMTP_HOST=mailpit uv run pytest -q --no-cov` — 514 passed, 20 skipped. Infrastructure tests skipped because host-published service ports are unavailable; the opt-in live PostgreSQL/Qdrant/Redis tests were run separately and passed.
- Bounded Qdrant-only benchmark: 100,000 synthetic 384-dimensional points, 512-point batches, indexed in 83.05 seconds (1,204 points/s). Across 100 exact-vector queries, p50 was 54.22 ms, p95 75.51 ms, p99 99.22 ms, with 100% top-1 exact-match recall. The temporary collection was removed. Qdrant current memory afterward was 89 MiB and host available memory was 5.9 GiB; the observed 542 MiB cgroup peak is the container lifetime high-water mark, not a benchmark-specific peak. This does not measure source extraction, embedding throughput, semantic relevance, or 1m-vector behavior.
- Current checks: Ruff and format passed; Pyright reported zero diagnostics. The dashboard passed lint, typecheck and all 148 Vitest tests. Local production dashboard build and Docker builds for API, worker, scheduler and dashboard passed; Compose config and `git diff --check` passed.
- A full-stack `make restart` preserved both current Qdrant points and the completed cited RAG answer. The authenticated browser reopened the [two-point index](../../screenshots/phase12-populated-index-after-full-restart.png) and the [answer with citation](../../screenshots/phase13-cited-answer-after-full-restart.png). API startup recovered after PostgreSQL restarted.
- After the final worker rebuild, API and dashboard returned HTTP 200; API, Keycloak, PostgreSQL, Qdrant, Redis, MinIO, MySQL, MongoDB and Ollama were healthy, and the worker was running. PostgreSQL had two current chunks, zero stale chunks, and one completed Ollama RAG run. Repository-wide `uv run pytest -q --no-cov` passed 512 tests with 20 infrastructure-dependent skips; Ruff, formatting, Pyright, Compose config and `git diff --check` passed. The repository's 70% coverage gate remains open.
- A disposable account completed real OIDC sign-in, MinIO upload, worker indexing, chunk inspection, and authenticated vector search. Local Ollama `all-minilm` returned 384-dimensional embeddings. Two synthetic documents each have one completed indexed chunk and one Qdrant point; the vector-index panel shows two accessible points. See [completed index](../../screenshots/phase12-real-ollama-index-complete.png), [chunks](../../screenshots/phase12-real-ollama-chunk.png), and [both-source search](../../screenshots/phase12-real-ollama-both-vectors-search.png).
- Indexing a second document exposed a Qdrant deletion bug: the version-only delete filter removed the first document's point. The filter now always includes document ID. Retrying an unchanged completed document checks its Qdrant count and rebuilds missing vectors; scheduled reconciliation checks the count too. Reindexing the first source advanced it to version 2, and live Qdrant counts became 1 point for each document, 2 total. A focused deletion-filter regression test passed, and the live PostgreSQL/Qdrant reconciliation test passed with missing-vector and stale-chunk cases. Running reconciliation on the acceptance knowledge base removed its old version-1 database chunk, leaving two current chunks and zero stale chunks.
- A Redis cache hit returned the real previously computed embedding while Ollama was stopped. The local provider does not bill tokens; estimated input tokens did not match Ollama's returned `prompt_eval_count` for the same synthetic text, so usage reconciliation remains open. OpenAI still returned `credit_balance_exhausted` after the local `.env` update.
- Direct semantic chunking with the real Ollama `all-minilm` model produced two chunks from three synthetic paragraphs with valid source offsets. Corpus-level grouping quality is unmeasured.
- Off-site snapshot/restore, realistic scale benchmarks, and full provider-cost reconciliation remain open. The earlier empty-index restart section below records the state before Ollama became available.

## 2026-12-12 restart verification

- `make restart` completed against the full Compose profile without removing volumes. Before and after restart, live PostgreSQL contained 4 knowledge bases, 2 indexed documents, 0 indexed chunks, 0 RAG conversations, and 0 RAG runs. Qdrant retained the same 4 knowledge-base collections, each with 0 points.
- After restart, API `/health/live` and the dashboard root returned HTTP 200. API, Keycloak, PostgreSQL, Qdrant, Redis, MinIO, MySQL, MongoDB, and Mailpit reported healthy; worker and scheduler were running. `docker compose config -q` passed.
- A disposable local Keycloak account signed in through the dashboard, created and completed a workspace, created an Ollama knowledge base, and configured a healthy local MinIO connection. The browser uploaded synthetic text and queued indexing (HTTP 202). The first worker attempt failed with `ConnectorError` because Compose omitted `CREDENTIAL_ENCRYPTION_KEY` from the worker; after adding the worker setting and recreating it, retrying the same source reached embedding and failed as `embedding_provider_failed` because Ollama was unavailable. The local credential encryption key was generated in ignored `.env`; no key is in Git.
- A second `make restart` preserved 5 knowledge bases, 3 indexed documents, 0 chunks, 1 RAG conversation, 1 RAG run, and 4 storage objects. Qdrant retained 5 empty collections. The authenticated browser reopened the uploaded synthetic file after restart; see [upload and worker status](../../screenshots/phase12-13-index-retry.png) and [source after restart](../../screenshots/phase12-upload-after-restart.png).
- The authenticated knowledge-base detail tabs loaded after restart: [Embeddings](../../screenshots/phase12-authenticated-embeddings-tab.png) showed the local model and conservative 62-token failed-provider reservation, [Chunks](../../screenshots/phase12-authenticated-chunks-tab.png) showed zero current chunks, and [Vector index](../../screenshots/phase12-authenticated-vector-index-tab.png) showed zero accessible points. These are live empty-state screenshots, not successful search evidence.
- This establishes metadata, source-object, and empty-collection restart persistence. Populated-index persistence and successful search remain open. Two attempts to pull the pinned Ollama image failed with a network connection reset, and the configured OpenAI credential is quota exhausted.

Date: 2026-12-10.

Earlier focused evidence: combined Phase 12 vector, usage, live RBAC, snapshot, reconciliation, worker-recovery, quota and Redis-cache acceptance passed **33/33**. An earlier authenticated browser uploaded a synthetic file (201) and queued indexing (202); the worker reached OpenAI but failed with 0/1 chunks because the provider returned HTTP 429 `insufficient_quota` / `credit_balance_exhausted`. This failure is superseded by the local Ollama acceptance above and is retained as provider-error evidence. The embedding cache remains provider/model/dimension/content scoped with a 7-day TTL. Earlier empty-index and failed-provider screenshots are historical; populated-index and successful cited-answer screenshots are linked in the current acceptance section.

The targeted Pyright run for production code and the added integration tests passes with zero diagnostics. An expanded run that also included `test_vector_engine.py` reports three diagnostics on unchanged lines 124, 125 and 310 in that existing test file; the diagnostics concern optional `workbook.active` and an unknown mocked Qdrant response value.

## 2026-12-10 detail-panel follow-up

- Added accessible Overview, Embeddings, Chunks and Vector index tabs with roving keyboard focus. Chunk and index requests are deferred until their panels are selected.
- Added document chunk inspection and a live Qdrant point count filtered by workspace, knowledge base and the caller's document owner/grant ACL.
- Dashboard detail/API tests: **21 passed**. Dashboard typecheck and lint passed.
- `test_vector_engine.py`: **21 passed**, including the filtered Qdrant count request. Ruff and targeted Pyright for the changed API implementation passed.
- Live PostgreSQL/Qdrant RBAC acceptance passed and now verifies index statistics count only accessible points before grant, after grant, after legacy-document grant, and after revoke (**0 → 1 → 2 → 1**); a stranger sees only their own point. Live model-migration acceptance was rerun: **1 passed**.
- A first complete dashboard-suite run hit one pre-existing MonitoringPage measure assertion; the subsequent full run passed **147/147** tests.
- `docker compose build api worker scheduler dashboard` and `docker compose up -d api worker scheduler dashboard` succeeded without removing volumes. API health returned HTTP 200; dashboard returned HTTP 200; OpenAPI lists the index-stats and document-chunks routes; the worker registered both model-migration tasks; the scheduler exposes vector reconciliation at 900 seconds and model-migration reconciliation at 300 seconds.
- The integrated browser reached the deployed dashboard sign-in page but had no authenticated session. Tabs therefore have component/API test and production-build evidence, not live authenticated browser evidence.
- Text-like extraction now detects non-UTF encodings using the pinned `charset-normalizer` dependency and rejects ambiguous short samples rather than silently decoding them incorrectly. `test_vector_engine.py` passes **23 tests**, including both cases; Ruff and Pyright pass.
- Rebuilt and redeployed API/worker/scheduler with that dependency; API health returned HTTP 200, worker task registration remained intact, and a deployed-worker Latin-1 extraction smoke test returned the expected text.
- These checks do not establish successful real-provider indexing/search, browser screenshots, full-stack restart persistence, or scale performance.
# 2026-12-09 follow-up verification

The reindex cancellation and Qdrant outage handling fixes were added after the initial slice. A focused unit test covers collection creation behavior. Live cancellation during reindexing and an unavailable Qdrant service still require integration verification; these changes do not advance Phase 12 to complete.

Follow-up checks: Ruff check passed and Ruff format check passed for the three changed Python files. Pyright reported 0 errors and 0 warnings for the same files. Two focused pytest attempts reached no test output and timed out after 30 seconds; the new test is therefore **not verified**. The first `uv` invocation also required a writable cache override (`UV_CACHE_DIR=/tmp/uv-phase12-cache`). No live Qdrant or worker workflow was run for this follow-up.

Further follow-up: failed indexing now attempts to remove the incomplete vector version and its PostgreSQL chunks; retrieval joins the current storage object and excludes deleted objects. Ruff check and format pass for all four touched Python files. These paths still require live integration tests.

Final focused test result: `.venv/bin/python -m pytest apps/api/tests/test_vector_engine.py -q -o addopts='' -p no:cacheprovider` passed **6 tests in 16.83 seconds**. This verifies extraction, chunk IDs, cache-key scoping and Qdrant collection error branching at unit level. Live worker cancellation, deleted-source retrieval and failed-job cleanup remain unverified.

The final Ruff check passed for the four touched Python files. A subsequent targeted Pyright run exceeded its 35-second limit without diagnostics, so the final worker and endpoint edits do not have a completed type-check result in this follow-up.

Document-processing follow-up: `.venv/bin/python -m pytest apps/api/tests/test_vector_engine.py -q -o addopts='' -p no:cacheprovider` passed **8 tests in 16.40 seconds**. Added cases verify HTML block extraction without active-content text and scanned PDF `ocr_required` status. This is focused unit evidence; extraction accuracy on representative production documents remains pending.

Reindex ordering follow-up: the worker now commits the verified new document version before deleting old vectors. Ruff check passes for the changed worker and extractor. Live fault-injection for a PostgreSQL commit failure and Qdrant cleanup failure remains pending.

The subsequent targeted Pyright run for the vector engine and indexing worker completed with **0 errors and 0 warnings** after correcting Redis cache decoding types. Ruff check and format check pass for the same files and the focused tests.

## 2026-12-10 follow-up

- `uv run pytest --no-cov apps/api/tests/test_vector_engine.py apps/api/tests/test_vector_usage.py`: **21 passed**.
- `uv run pytest --no-cov apps/api/tests/test_vector_engine.py -q`: **17 passed**, including a new regression test that confirms missing OpenAI credentials prevent any HTTP embedding request.
- `RUN_PHASE12_VECTOR_ACCEPTANCE=1` initially attempted the default host PostgreSQL address and was refused. Rerunning against the active container addresses (`POSTGRES_HOST=172.18.0.6`, `QDRANT_URL=http://172.18.0.4:6333`) passed **1 live document-access acceptance test** against PostgreSQL and Qdrant.
- Knowledge-base detail UI tests: **2 passed**. Dashboard lint/typecheck passed. Repository Pyright: **0 errors**. `docker compose config --quiet` and `git diff --check` passed.
- Qdrant v1.13.4 snapshot/restore acceptance passed on a unique temporary collection with one synthetic point, matching restored point count and checksum handoff; the collection was removed.
- Ollama remains opt-in and stopped; it was not used for the requested OpenAI-only acceptance. No successful Ollama embedding call is claimed.

## OpenAI provider acceptance follow-up

- The local ignored `.env` contains OpenAI configuration. No credential value is recorded here.
- With explicit authorization for synthetic content, an authenticated browser upload returned `201 Created` and the indexing request returned `202 Accepted`. The worker called the OpenAI embeddings endpoint and the job failed with `embedding_provider_failed` at 0/1 chunks because the provider returned HTTP 429. A separate synthetic-only diagnostic identified `insufficient_quota` and `credit_balance_exhausted`.
- The embedding adapter now reports safe machine-readable `embedding_provider_quota_exceeded` and `embedding_provider_rate_limited` errors for OpenAI HTTP 429 responses. It does not expose the provider response body. Three mocked classification cases pass.
- Combined vector-engine and usage tests: **25 passed**. Ruff check/format and targeted Pyright for the engine pass.
- `docker compose build worker` passed. The running worker was not restarted during this verification, and no additional provider request was sent; the prior failed job retains its original generic error.
- Do not retry the live document until provider credits/quota are available. No successful embedding, vector search, browser screenshot, or provider billing reconciliation has been established. Ollama remains stopped and was not used.

## Membership invalidation acceptance follow-up

- Extended the PostgreSQL/Qdrant acceptance test to suspend, reactivate and remove a granted member through the membership endpoints.
- The suspended and removed member receives `403` for document listing, vector search and hybrid retrieval. Reactivating the member restores the still-existing document grant; revoked grants remain revoked.
- Live command: `RUN_PHASE12_VECTOR_ACCEPTANCE=1 POSTGRES_HOST=<active PostgreSQL container IP> QDRANT_URL=http://<active Qdrant container IP>:6333 uv run pytest --no-cov apps/api/tests/test_vector_rbac_integration.py -q -o addopts='' -p no:cacheprovider`.
- Result: **1 passed in 23.10s** against live PostgreSQL and Qdrant. The test uses an isolated synthetic workspace and rolls its database transaction back and deletes its temporary Qdrant collection.
- Bulk auditing migrated legacy/ownerless documents at scale remains open.

## Populated snapshot recovery acceptance

- Added opt-in test `test_populated_collection_snapshot_restore_preserves_points`, which snapshots and restores a temporary Qdrant collection containing **1,000 synthetic points**.
- The restore sends Qdrant's returned checksum and verifies exact point count and the full set of point IDs before deleting the temporary collection.
- Command: `RUN_PHASE12_VECTOR_ACCEPTANCE=1 QDRANT_URL=http://<active Qdrant container IP>:6333 uv run pytest --no-cov apps/api/tests/test_vector_snapshot_integration.py -q -o addopts='' -p no:cacheprovider`.
- Result: **1 passed in 17.82s** against the running Qdrant v1.13.4. Ruff check/format and targeted Pyright pass.
- This does not verify off-site backups, retention, recovery after volume loss, or disaster recovery.

Final combined verification: vector engine, usage, live PostgreSQL/Qdrant RBAC, populated snapshot, reconciliation, worker recovery, quota and Redis cache acceptance tests passed **33/33 in 27.27s**. The first combined run exposed a pooled async database connection crossing pytest event loops; the reconciliation and recovery acceptance tests now dispose the shared engine around their isolated database work. Ruff check/format, targeted Pyright, Compose config and `git diff --check` passed.

## 2026-12-10 safe model migration

- Added migration `d9e8f7a6b5c4` after `c72a1e9b4d30`; applied it to the live PostgreSQL database.
- Implemented a persisted shadow-rebuild workflow with quota-accounted target embeddings, source-consent checks, current document ACL payloads, exact point-count verification, and an atomic knowledge-base configuration/collection switch.
- New indexing, retry, restore, update, and deletion operations are gated while a migration is active. Source-object deletion is serialized against final verification. Pre-cutover failures preserve the current collection and trigger target cleanup; post-cutover cleanup waits for a 15-minute grace period and is retried by a five-minute reconciliation task.
- Live command: `RUN_PHASE12_VECTOR_ACCEPTANCE=1 POSTGRES_HOST=<active PostgreSQL container IP> QDRANT_URL=http://<active Qdrant container IP>:6333 uv run pytest --no-cov apps/api/tests/test_vector_model_migration_integration.py -q -o addopts='' -p no:cacheprovider`.
- Result: **1 passed in 25.97s** against live PostgreSQL and Qdrant. The test verifies completed cutover, grant/owner payload preservation, pre-cutover provider failure keeping the active collection intact, and deferred old-collection cleanup. Embeddings are deterministic and mocked; no external provider request was made.
- Targeted Pyright reports zero diagnostics; Ruff check and format pass for the changed implementation and test files. Real-provider migration, hard worker termination, concurrent scheduler races, and large-index migration performance remain open.
- Combined focused regression run: embedding quota unit tests, PostgreSQL usage accounting, worker recovery and model migration passed **10/10** against live PostgreSQL/Qdrant with synthetic provider adapters.

## Incremental reconciliation acceptance

- Added opt-in `test_reconciliation_schedules_changes_and_removes_stale_points` using an isolated PostgreSQL transaction and a temporary Qdrant collection.
- The test changes a source checksum, retries an expired pending job, detects an indexing job stale for more than ten minutes as `worker_interrupted` and dispatches a replacement, then runs reconciliation twice to verify no duplicate dispatch. It also checks deleted-source chunk/vector cleanup and stale/orphan-point removal across a 1,000-point Qdrant scan.
- The configured 15-minute Celery Beat schedule is asserted. Test command: `RUN_PHASE12_VECTOR_ACCEPTANCE=1 POSTGRES_HOST=<active PostgreSQL container IP> QDRANT_URL=http://<active Qdrant container IP>:6333 uv run pytest --no-cov apps/api/tests/test_vector_reconciliation_integration.py -q -o addopts='' -p no:cacheprovider`.
- Result: **1 passed in 22.75s** standalone and **1 passed in the 27.27s combined suite** against live PostgreSQL and Qdrant. The test-local connection lifecycle avoids reusing pooled asyncpg connections across pytest event loops. Ruff check/format and targeted Pyright pass.
- Multi-scheduler races and performance through 1m points remain unverified.

## Worker cancellation and retry acceptance

- Added opt-in PostgreSQL/Qdrant acceptance for a Qdrant interruption immediately after a partial upsert and cancellation after the first 32-chunk batch during reindexing.
- The partial-upsert scenario verifies that uncommitted chunks and unverified Qdrant points are removed, then retries the same failed job to completion. The cancellation scenario verifies that the attempted version is removed while the prior completed version and vector remain searchable by version.
- The first injected failure exposed expired ORM attributes being read after `session.rollback()` in the worker's cleanup path. The worker now captures the collection and document identifiers before entering the failure-prone section and uses those stable values during cleanup.
- Command: `RUN_PHASE12_VECTOR_ACCEPTANCE=1 POSTGRES_HOST=<active PostgreSQL container IP> QDRANT_URL=http://<active Qdrant container IP>:6333 uv run pytest --no-cov apps/api/tests/test_vector_recovery_integration.py -q -o addopts='' -p no:cacheprovider`.
- Result: **2 passed in 14.48s** standalone and **2 passed in the 27.27s combined suite** against live PostgreSQL and Qdrant using synthetic storage content and mocked embeddings; no external provider request was made.
- Final combined command also passed **33/33** vector, usage, RBAC, snapshot, reconciliation, recovery, quota and Redis cache tests in 27.27s. Ruff check/format, targeted Pyright, Compose config and `git diff --check` passed. `docker compose build worker` succeeded with the stable-identifier cleanup fix; the running worker was not restarted.
- Hard worker-process termination, provider outages, cancellation at every transition, and database/Qdrant cleanup failures remain unverified.

## Quota and Redis cache acceptance

- Added live PostgreSQL checks showing a reservation is counted before provider completion, a second concurrent request cannot exceed the workspace monthly token quota, usage from the previous UTC month is excluded, and a provider failure is recorded as `unknown`.
- Added live Redis acceptance verifying an embedding write, its seven-day TTL, and a repeat request served from Redis without a second provider call. The provider HTTP transport returns synthetic embeddings; this does not represent live provider billing.
- Results: **2 PostgreSQL quota/accounting tests passed in 12.63s** and **1 Redis cache test passed in 17.34s**; all three passed again in the final 33-test combined suite. No real OpenAI request was made.
- Real-provider cache behavior and billed-token/cost reconciliation remain blocked on OpenAI credits and provider usage access.
