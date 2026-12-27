# Phase 14 acceptance checklist

## Verified implementation slice

- [x] Build the task catalog from registered executable node types.
- [x] Provide templates composed of implemented source and storage tasks.
- [x] Load saved pipeline definitions and restore graph positions in the builder.
- [x] Autosave bounded, workspace-scoped draft definitions with optimistic revisions.
- [x] Keep draft writes separate from immutable pipeline versions and block publication while a draft is pending.
- [x] Expose existing RAG retrieval top-K and semantic-threshold controls.
- [x] Add focused API, dashboard client, graph serialization, and RAG UI tests.
- [x] Compile the PostgreSQL upgrade and downgrade DDL for both Phase 14 migrations.
- [x] Apply the full Alembic chain, including both Phase 14 migrations, to a disposable isolated PostgreSQL 16 database; the database container was removed afterward.
- [x] Back up the persistent Compose PostgreSQL database and apply Phase 14 revision `6f2a4c8d1b3e`; verify the revision and five Phase 14 tables.
- [x] Back up the database before applying pending Phase 11 revision `7a11b2c3d4e5`; rebuild and deploy the current API without removing persistent volumes.
- [x] Manage workspace prompt templates with validated placeholders, optimistic revisions, and audit records.
- [x] Create and update workspace evaluation sets; run deterministic Precision@k, Recall@k, and MRR evaluations and persist per-case results.
- [x] Compare configured, allowlisted models against the same retrieved evidence while enforcing embedding and external-content consent.
- [x] Stream grounded RAG answers over SSE, validate citations before final persistence, and persist cancellation when the client disconnects.
- [x] Add Playground UI for prompt selection/management, evaluation sets/runs, configured model comparison, live answer text, and cancellation.

## Open acceptance

- [ ] Raise the plain default Python coverage gate to 70%; the latest plain run passed 550 tests with 25 skips but measured 65.82%. The infrastructure-enabled full suite passed 569 tests with 6 skips and 71.50%, so the configured integration gate passes.
- [x] Align ORM metadata with the two existing notification indexes, exclude Dagster-owned tables from Core autogeneration, and run `alembic check` on disposable and persistent PostgreSQL; both report no new upgrade operations.
- [x] Verify browser failure/retry and status workflows in Chromium and Firefox (11 tests passed in each), including prompt/evaluation/comparison management failures, pipeline cancel retry, persisted run errors, autosave recovery/conflicts, and keyboard task connection. Chromium Axe and responsive checks pass. These browser API paths use fixtures; database persistence is covered separately.
- [x] Verify tested keyboard alternatives for graph task insertion/connection, focusable controls, and responsive layouts. Full keyboard-only navigation and an actual screen-reader session remain open.
- [x] Verify autosave network-failure retry, reload recovery, competing editor revisions, stale-write rejection, and unsaved-publish protection in browser tests and isolated PostgreSQL tests.
- [ ] Complete screen-reader acceptance with Orca, including status announcement and the real authenticated flow. The headed Firefox probe recorded spoken focus for the builder's task and connection controls after the user focused Firefox. Firefox exposed the successful connection status in accessibility events, but Orca did not speak it. The real browser flow previously stayed at “Opening workspace” with local `401` responses.
- [x] Accept pipeline failure and cancellation through isolated workers against `phase14_test`. A Celery `control.fail` run persisted `failed` / `TASK_EXECUTION_FAILED`, and an active `control.delay` run cancelled through the endpoint handler persisted `cancelled` / `CANCELLED`. A separate Dagster run rejected an invalid API key with HTTP 401, accepted a valid workspace-scoped API key through the HTTP cancellation route after worker start, and persisted `cancelled` / `CANCELLED`.
- [ ] Complete external-provider acceptance. Local Ollama completion and streaming passed; two authorized, consented OpenAI requests returned `provider_rate_limited` with retries disabled, so external performance and successful response remain unverified.
- [x] Define local engineering targets for graph validation and draft persistence, then run the isolated benchmark. See [performance targets](PHASE_14_PERFORMANCE_TARGETS.md); these are not production SLA targets.
- [x] Verify prompt-template CRUD, revision conflicts, workspace isolation, audits, multi-case evaluation persistence, failed evaluation persistence, model-comparison partial failures/owner scope, and resource lifecycle on disposable PostgreSQL.
- [x] Verify concurrent first draft saves serialize through PostgreSQL and the stale writer receives a revision conflict.
- [x] Run isolated Redis and Qdrant integration tests against the live local services (2 passed).
- [x] Run all three shipped pipeline templates to successful completion on isolated PostgreSQL, synthetic CSV, and temporary local storage.
- [x] Deploy the current API against the persistent database; health is `alive`, Alembic is at `7a11b2c3d4e5 (head)`, OpenAPI exposes the Phase 14 draft and RAG routes, and `alembic check` reports no new upgrade operations.
- [ ] Complete remaining app-specific screen-reader and external-provider acceptance gates. The external provider is still rate-limited after a second synthetic request with retries disabled.

These open items mean Phase 14 is not accepted or complete. See the [Phase 14 test report](./PHASE_14_TEST_REPORT.md) for exact evidence and blockers. The persistent Compose database is at `7a11b2c3d4e5`; the current API image is deployed and exposes the Phase 14 routes.
