# Phase 04 Completion and Verification Report

Current reconciliation (2026-12-09): the `redirect_uri` rejection in the
original verification table below is historical. A later authenticated
Keycloak-to-dashboard callback passed with real session cookies, as recorded
in the [Phase 05 report](PHASE_05_COMPLETION_REPORT.md). The full current
live-route acceptance and external provider flows remain open; see the
[remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

## Status

**In progress.** Dashboard implementation, local Keycloak authentication,
static checks, production build and fixture-backed browser flows have passing
evidence. Complete authenticated acceptance across all current workspace
routes and authorized Google/GitHub provider paths remains open.

## Delivered

- Responsive Next.js dashboard shell with workspace selection, permission-aware
  navigation, command menu, theme preference, account settings and help.
- Same-origin backend-for-frontend proxy with allowlisted API roots,
  server-side HttpOnly cookie forwarding, origin checks for mutations,
  correlation IDs, no-store responses and sanitized API errors.
- Shared OIDC PKCE redirect flow for sign-in and registration, same-origin
  post-auth return paths, and client-identified logout requests.
- Real API-backed overview and metadata workflows for data sources, connectors,
  pipelines and versions, pipeline runs/tasks, datasets/versions, and audit
  events. Unsupported execution, connector operations and data access actions
  are clearly unavailable rather than represented as functional controls.
- Workspace membership and permission checks, owner membership creation,
  paginated/searchable resource endpoints, permission-aware summary counts and
  metadata response fields used by the dashboard.
- Focused workspace authorization/pagination and dashboard entry-state tests.
- Dashboard pagination/search contracts reconciled with API response envelopes.
- Compose-only API service URL set to `http://api:8000`; local development
  continues to use `http://localhost:8000`.
- Local Keycloak client allowlist includes dashboard ports 3000 and 3001.
- Capability-aware navigation and debounced, permission-gated, workspace-scoped
  command-palette search for supported resources.
- Shared workspace creation flow, profile data, dynamic resource breadcrumbs,
  explicit access-denied destinations, session-expiry cache cleanup, bounded
  API requests, root loading/error boundaries, and reusable accessible charts.
- Focused capability, data-table and chart tests; Playwright/Axe browser test
  coverage and CI browser installation/run steps.
- Frontend architecture, design-system, API/state, notification, test and
  dashboard-runbook documentation, plus 12 Phase 04 flowchart source/preview
  pairs (32–43).
- Public `/demo` route for exploring clearly labeled, browser-local simulated
  data without authentication; it does not expose live workspace data.

## Original Phase 04 verification snapshot

| Check | Result |
| --- | --- |
| `pnpm --filter @platform/dashboard lint` | Passed |
| `pnpm --filter @platform/dashboard typecheck` | Passed |
| `pnpm --filter @platform/dashboard test` | 14 tests passed |
| `pnpm --filter @platform/dashboard build` | Passed |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed |
| Prettier check for dashboard source, tests, config and shared UI tokens | Passed |
| `pnpm test:e2e` | 7 Playwright/Axe tests passed with isolated fixtures |
| `uv run ruff check` on changed API modules and tests | Passed |
| `uv run ruff format --check` on changed API modules and tests | Passed |
| `uv run pyright` | Passed |
| `uv run pytest` | 34 passed, 4 infrastructure checks skipped; 70.56% coverage |
| Browser dashboard at `http://localhost:3001/` | Signed-out state rendered |
| API root at `http://localhost:8000/` | HTTP 200 |
| Dashboard BFF `/api/backend/auth/me` | HTTP 401 without a session, as expected |
| Live OIDC sign-in at original run | Historical blocker: Keycloak returned HTTP 400, `Invalid parameter: redirect_uri`; a later local callback passed |

The skipped infrastructure checks reported PostgreSQL, Redis, MinIO and Qdrant
unavailable on their configured local ports. The dashboard and API endpoints
were already running during browser verification.

## Historical OIDC blocker and current next action

At the time of the original Phase 04 run, the browser reached the live
Keycloak issuer at `http://localhost:8080`, but its existing
`data-platform-dashboard` client did not allow
`http://localhost:3001/api/auth/callback`. The checked-in realm source now
allows the development dashboard origins on ports 3000 and 3001. Updating the
live client's redirect URIs, web origins and post-logout redirect URIs was the
action recorded then. A later local callback succeeded; the remaining current
task is full authenticated workspace-route acceptance and external provider
testing.

No credentials were entered during the failed historical browser attempt. Do
not mark Phase 04 complete until all required workspace pages have been
checked with authenticated API data.

The fixture-backed browser suite passes against deterministic test responses.
Those fixtures do not validate every live API authorization path; complete the
protected-route acceptance before marking Phase 04 complete.

## Current verification addendum

On 2026-12-08/09, dashboard lint, typecheck, 73 unit tests, production build,
and Docker image build passed. The full Chromium/Firefox browser suite passed
30 tests and skipped 30 live-dependent cases. Separate live local Keycloak
checks passed TOTP/recovery-code login, registration and login/error forms;
the authorization-code exchange test requiring an authorized test username
and password was skipped. The 48-case authentication viewport/Axe matrix
passed; 112 authentication screenshots are recorded across the broader
matrix. The refreshed dashboard container and API are reachable and healthy.
These checks do not replace authenticated acceptance of every workspace route.

## Relevant routes

- Dashboard entry: `/`
- Workspace pages: `/w/{workspaceSlug}/overview`, `/data-sources`,
  `/connectors`, `/pipelines`, `/pipeline-runs`, `/datasets`, `/audit-logs`,
  and `/settings`
- Help: `/help`
- API documentation: `http://localhost:8000/docs`
- Dashboard host port: `DASHBOARD_PORT` (3000 by default; 3001 for the
  browser-verified running instance)

## Brand history

This report records Phase 04 evidence at the time it was completed. The
current Core identity and later cross-cutting implementation are documented
in the [Core branding completion report](../branding/COMPLETION_REPORT.md).

## Theme, branding, and toast extension

The dashboard now has centralized monochrome tokens, the Core symbol and assets, and one enhanced root Sonner notifier. Existing implemented metadata mutations use shared feedback. Full authenticated workspace-route verification remains open. See [extension report](PHASE_04_THEME_BRANDING_NOTIFICATION_REPORT.md) for coverage and verification evidence, the [frontend guides](../frontend/README.md), [runbook](../runbooks/dashboard.md), and [flowchart index](../../flowcharts/README.md).

## Interactive demonstration extension

The separate `/demo` route has a reference-inspired visual redesign and browser-local interactive example workflows. It does not change the live API-backed routes. Scope and current verification are recorded in the [demo dashboard report](PHASE_04_DEMO_DASHBOARD_REPORT.md).

## Live dashboard visual parity extension

The authenticated workspace shell and overview now use the demo's visual design with real API data. Planned sections remain disabled. See the [visual parity report](PHASE_04_LIVE_VISUAL_PARITY_REPORT.md).
