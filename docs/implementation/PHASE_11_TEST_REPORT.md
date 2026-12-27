# Phase 11 test report

Original report: 2026-12-09. Updated evidence below: 2026-12-13.

## 2026-12-13 Phase 11 verification

| Check | Result |
| --- | --- |
| Disposable PostgreSQL 16 `alembic upgrade head` | Passed through `7a11b2c3d4e5` after correcting an overlong foreign key identifier. |
| Disposable PostgreSQL `alembic check` | Passed: no new upgrade operations detected. Existing generated-column and cyclic-FK warnings came from older schema. |
| Disposable PostgreSQL `alembic downgrade 6f2a4c8d1b3e` and re-upgrade | Passed with no user data in the disposable database. The normal Compose database was not changed by this isolated check. |
| Focused notification alert rule, escalation, connector, and delivery tests | 32 passed before the alert silence endpoint was added; its focused follow-up test is tracked in the final gate below. |
| Focused processing, alert rule, and escalation tests | 21 passed. |
| Processing event regression after adding assertions | 1 passed; the processing result test now checks profile-completed and quality-degraded outbox events alongside the existing completion event. |
| `uv run ruff check .` and `uv run ruff format --check .` | Passed after Phase 11 edits; 236 files already formatted. |
| `docker compose --profile full config -q` | Passed. |
| Isolated evaluator against disposable PostgreSQL | First evaluation produced one firing alert, one evaluation row, and one `alert.firing` outbox event. Re-evaluation kept one alert and one firing event while increasing history to two rows. Changing the threshold and evaluating again resolved the alert and emitted one `alert.resolved` event. The disposable container was stopped afterward. |
| `uv run pytest -q` | 548 passed, 25 skipped, 2 warnings. Command failed the repository coverage gate: 65.70% against required 70%. Infrastructure and later-phase acceptance tests account for the listed skips; this is not a Phase 11 completion pass. |
| `pnpm --dir apps/dashboard build` | Passed. New alert, rule, and escalation routes appeared in the generated route list. |
| Full dashboard Vitest run | An initial concurrent run had 155 passed and 3 knowledge/storage failures. The clean single-worker rerun passed all 37 files and 159 tests, including the new alert-page test. |
| `pnpm --dir apps/dashboard lint` and `pnpm --dir apps/dashboard typecheck` | Passed after the Phase 11 frontend changes. An earlier typecheck overlapped generation/removal of `.next-e2e` types and failed with missing generated files; the clean rerun passed. |
| `uv run pyright` | Passed with 0 errors and 0 warnings. |

## Persistent deployment update (2026-12-13)

Before reconciling the pending Phase 11 migration, the persistent Compose database was backed up to `/tmp/core-phase14-before-phase11-20261213.dump` (1,104,722 bytes; SHA-256 `5a850030cd0ff7761885be1c686419a0fe9df62ca98d158114a18a8c6bf29ff0`) and the archive was validated with `pg_restore --list`. The database advanced from `6f2a4c8d1b3e` to `7a11b2c3d4e5`. The current API image was rebuilt from the worktree and deployed without removing persistent volumes; health returned `alive` and OpenAPI exposed the current application routes. Alembic now excludes Dagster-owned storage tables from Core schema comparison and reports no new upgrade operations. This deployment does not close the Phase 11 provider, tenant-isolation, event-coverage, retention, or browser acceptance gates.

The earlier report recorded the Compose database at `d9e8f7a6b5c4`; that state has since been superseded. External SMTP, Slack, and webhook test resources remain unavailable for live provider verification.

## Code and unit-test verification

| Command | Result |
| --- | --- |
| Last repository-wide `uv run pytest` | 447 passed, 10 skipped, 2 warnings; 70.01% coverage, meeting the repository's 70% gate. This full run preceded the final live migration. |
| `uv run ruff check .` | Passed. |
| `uv run ruff format --check .` | Passed; 189 files already formatted. |
| `uv run pyright` | 0 errors, 0 warnings, 0 informations. |
| `pnpm --dir apps/dashboard test` | 31 test files passed; 136 tests passed. |
| `pnpm --dir apps/dashboard lint` | Passed. |
| `pnpm --dir apps/dashboard typecheck` | Passed. |
| Dashboard Prettier check for changed files | Passed. |
| `pnpm --dir apps/dashboard build` | Production Next.js build passed. |
| `uv run alembic heads` | Current source head: `e5f6a7b8c9d0`. |
| `uv run alembic check` | Blocked: PostgreSQL at `127.0.0.1:5432` refused the connection. |
| `uv run pytest apps/api/tests -q --no-cov` | 423 passed, 2 PostgreSQL acceptance tests skipped, 2 warnings. |

Focused notification tests cover safe static templates, recipient scoping, outbox retry behavior, webhook HTTPS/allowlist/public-address checks, HMAC payload signing, encrypted webhook endpoint storage, SMTP acceptance, channel disablement, recipient membership revocation, preference scoping, worker retry/dead-letter behavior, and test-notification timestamps. The dashboard component tests verify signed-webhook creation and hide channel administration without `notifications.manage`.

## Additional live verification (2026-12-09)

| Check | Result |
| --- | --- |
| `uv run pytest apps/api/tests/test_notification_delivery.py -q --no-cov` | 16 passed, including validated-IP pinning, original-host TLS verification, daily/weekly digest content, and grouped worker acceptance. |
| Alert lifecycle focused test | Passed; Alertmanager sync creates a firing Phase 11 `NotificationAlert` and deliberately leaves workspace scope null for an untrusted label. |
| `docker compose --profile full config -q` | Passed. Dashboard now explicitly binds to all container interfaces so the host-published port works across its two Docker networks. |
| Isolated PostgreSQL migration | Applied notification migrations through `f1g2h3i4j5k6`, including the SSE trigger and recipient list/unread indexes. The API readiness endpoint reports PostgreSQL, Redis, MinIO, and Qdrant healthy. Downgrade was intentionally not run. |
| Updated runtime images | Updated isolated API and dashboard images built and deployed; API readiness remained healthy and dashboard returned HTTP 200. Persistent volumes were preserved. |
| Live SSE route authorization | API and dashboard proxy both returned HTTP 401 without authentication. No authenticated browser session was available in this tranche. |
| Phase 11 notification performance | Temporary PostgreSQL benchmark: 10k list p95 21.564 ms / unread 10.290 ms; 100k list p95 128.650 ms / unread 67.064 ms; 1m list p95 1725.982 ms / unread 1191.494 ms. Thresholds: 250 ms / 100 ms for 10k/100k and 2500 ms / 1500 ms for 1m. The 10k/100k and 1m thresholds passed; synthetic 1m data used realistic varied timestamps and no persistent benchmark rows. |
| Authenticated browser workflow | Local Keycloak/OIDC session opened workspace settings and inbox. Preference create/remove succeeded; email channel create/test/disable succeeded. The inbox rendered its empty state. |
| Browser channel send test | The first attempt returned HTTP 503 before an SMTP service was attached. After starting an isolated Mailpit on the verification stack, the browser received provider acceptance and Mailpit captured one test message. Both test channels were disabled afterward. This verifies local SMTP only, not an external provider. |
| Scheduler/worker | Refreshed Phase 11 scheduler tasks ran; sampled outbox-publish cycles reported zero due events. A fresh event-to-inbox materialization was not exercised. |

## Authenticated SSE implementation verification

| Command | Result |
| --- | --- |
| `uv run pytest apps/api/tests/test_notifications.py -q --no-cov` | 6 passed, including recipient-filtered SSE signals and listener cleanup. |
| `pnpm --dir apps/dashboard exec vitest run 'src/features/notifications/notification-bell.test.tsx' 'src/app/api/backend/[...path]/route.test.ts'` | 12 passed, including authenticated streaming proxy and query invalidation. |
| `pnpm --dir apps/dashboard lint && pnpm --dir apps/dashboard typecheck` | Passed. |
| Focused Ruff and Pyright checks for the API endpoint | Passed. |

These checks include code and isolated database evidence. A live temporary notification insert emitted the expected workspace/user-scoped `LISTEN/NOTIFY` payload, and the inserted test row was cleaned up. Authenticated browser streaming and populated inbox acceptance remain unverified.

The 10 skips are infrastructure-gated: PostgreSQL catalog/monitoring RBAC acceptance, Dagster shared I/O against MinIO, PostgreSQL/MySQL/MongoDB/Redis/MinIO/Qdrant integration services, and raw-S3 integration. These are not Phase 11 live acceptance results.

## Not verified

- Downgrading the Phase 11 migrations; this was intentionally avoided to retain the applied schema.
- End-to-end cross-workspace isolation/RBAC behavior against a real database.
- Populated inbox and live outbox-to-notification materialization in the authenticated browser.
- External SMTP, Slack, or generic webhook delivery, including provider recovery. Local Mailpit acceptance does not verify an external provider.
- Alertmanager ingestion/synchronization and Phase 11 alert lifecycle/rules/escalations.
- Exercising authenticated SSE from a fresh database notification through the running browser.
- Secret rotation, retention, controlled service failure/recovery, and load/performance thresholds.

The implementation must remain IN_PROGRESS until these gates have evidence.
