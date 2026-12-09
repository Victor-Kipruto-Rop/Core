# Phase 12 test report

Date: 2026-12-10.

Latest focused evidence: vector extraction/chunking/cache tests: 8 passed. Knowledge-base list/details UI tests: 3 passed, including real file upload followed by storage upload and indexing request. The embedding cache is provider/model/dimension/content scoped with a 7-day TTL. Focused Pyright for the vector engine and dashboard lint/typecheck pass. Pyright: 0 errors. Frontend lint and typecheck: passed. `docker compose config --quiet`: passed. Phase 12 Alembic SQL from `e5f6a7b8c9d0:head` rendered all four tables. Dashboard production build passed, including the two new routes; API and worker container images built once, and a corrected migration rebuild is in progress. The root Python suite stalled on host infrastructure and was interrupted after initial tests; a Phase 12 focused run passed 4 tests. The auth callback regression passed 14/14 with a 15-second test timeout after load subsided; the storage and notification regressions also passed in isolation. The broad dashboard test run reported 134 passed and 3 failed; two failures passed when rerun in isolation, and an auth test still hit its five-second timeout under load. Qdrant returned HTTP 200 from the internal API network. A temporary 3-dimensional cosine collection passed real upsert, exact count and search (score >0.99), followed by collection deletion. Alembic upgraded the live PostgreSQL database from `a6b7c8d9e0f1` through Phase 10/11 to `7f12a3b4c5d6`; `alembic current` confirmed the new head. `alembic check` remains nonzero because Dagster-owned tables and the pre-existing Phase 11 query indexes are outside ORM metadata; no Phase 12 table drift was reported. Live PostgreSQL/Qdrant/Celery/MinIO indexing, provider behavior, browser screenshots and performance benchmarks remain unverified.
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
- The persistent Ollama Compose service and dedicated provider-egress network are configured, but the image download/model pull and real Ollama embedding call are still pending. No authenticated browser upload/search run or screenshot was captured.
