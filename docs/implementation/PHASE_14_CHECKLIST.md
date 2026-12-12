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
- [x] Manage workspace prompt templates with validated placeholders, optimistic revisions, and audit records.
- [x] Create and update workspace evaluation sets; run deterministic Precision@k, Recall@k, and MRR evaluations and persist per-case results.
- [x] Compare configured, allowlisted models against the same retrieved evidence while enforcing embedding and external-content consent.
- [x] Stream grounded RAG answers over SSE, validate citations before final persistence, and persist cancellation when the client disconnects.
- [x] Add Playground UI for prompt selection/management, evaluation sets/runs, configured model comparison, live answer text, and cancellation.

## Open acceptance

- [ ] Resolve or formally baseline unrelated schema drift before Alembic drift acceptance: `alembic check` on the isolated migrated database reports two pre-existing missing notification indexes (`ix_notification_workspace_recipient_created` and `ix_notification_workspace_recipient_unread`). It reported no Phase 14 schema operations. Do not repair unrelated notification schema under this phase.
- [ ] Complete browser end-to-end, keyboard/accessibility, autosave concurrency/recovery, and full pipeline execution acceptance.
- [ ] Measure Phase 14 latency/throughput thresholds and complete provider acceptance with the configured local model and authorized external providers.
- [ ] Verify evaluation and model-comparison persistence through isolated PostgreSQL, including failures and multi-case evaluation results.
- [ ] Complete infrastructure integration and browser E2E verification, then record final acceptance evidence.

These open items mean Phase 14 is implemented further but is not accepted or complete. See the [Phase 14 test report](./PHASE_14_TEST_REPORT.md) for local evidence and blockers. The persistent Compose database was not changed.
