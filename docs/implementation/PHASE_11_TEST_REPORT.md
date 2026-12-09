# Phase 11 test report

Date: 2026-12-09.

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
