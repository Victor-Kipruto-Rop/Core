# Phase 14 test report

## Current local evidence

- Full available Python unit suite: **539 passed, 12 skipped** (the skipped tests require explicitly enabled PostgreSQL/Redis/Qdrant acceptance infrastructure). This includes pipeline authoring, templates, prompt/evaluation/model routes, provider streaming, answer cancellation, and successful citation-validated stream completion.
- Full dashboard suite: **158 passed across 36 test files**, including builder, RAG prompt manager, SSE client, and authenticated Next.js streaming proxy.
- Dashboard production build passed. Dashboard ESLint, TypeScript checking, and workspace Prettier checks passed.
- Repository-wide Ruff check, Ruff format check, and Pyright passed.
- Both Phase 14 migration upgrade/downgrade scripts compiled to PostgreSQL DDL. The full Alembic chain, including both new migrations, upgraded successfully on a disposable isolated PostgreSQL 16 database; the container was removed afterward.
- `alembic check` against that migrated database reported only two pre-existing missing notification indexes (`ix_notification_workspace_recipient_created`, `ix_notification_workspace_recipient_unread`) and no Phase 14 schema operations.

The shared persistent Compose database was not used or modified. The initial offline-rendering limitation for the data-dependent migration was avoided by running the migration chain against an isolated disposable PostgreSQL instance.

These checks do not establish a globally clean schema drift check, browser end-to-end, accessibility, authorized external-provider, performance, draft concurrency/recovery, evaluation/comparison database persistence, or complete Phase 14 acceptance.

## Outstanding verification

- Resolve or baseline the unrelated notification-index drift before treating the global Alembic check as clean.
- Add and run browser, accessibility, autosave concurrency/recovery, and full execution acceptance.
- Verify persisted evaluation and comparison workflows against isolated PostgreSQL, including error paths and multi-case runs.
- Run infrastructure integration and measured performance/provider acceptance.

See the [acceptance checklist](./PHASE_14_CHECKLIST.md). Phase 14 remains in progress.
