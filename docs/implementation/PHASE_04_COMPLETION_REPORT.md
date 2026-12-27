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
- Authenticated workspace entry now resolves pending invitations before routing,
  accepts invitations only for the verified invited identity, and routes new
  memberships through persisted onboarding.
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

## Workspace entry and onboarding extension

The dashboard entry checks active memberships and invitations for the
authenticated, verified identity. Pending invitation listings do not return
email-link tokens, and acceptance revalidates the identity, invitation status
and expiry, workspace availability, and role scope in the API. Token-based
email acceptance remains supported. Invitation acceptance is audited.

Onboarding state belongs to each workspace membership. Existing memberships
are backfilled as complete to preserve current routing; newly created owner
and invited memberships begin incomplete. The dashboard routes incomplete
memberships through a setup-to-dashboard step, and completion is
persisted and audited by the API. The client gate is not an authorization
boundary; workspace membership and permissions remain server-authoritative.
See [ADR-028](../architecture/decisions/ADR-028-workspace-entry-invitations-and-onboarding.md)
and [flow 23](../../flowcharts/23-phase03-workspace-entry-and-invitations.md).

Verification for this extension:

- The focused API invitation, onboarding, and workspace-access suite passed:
  28 tests.
- The complete dashboard unit suite passed in single-worker mode: 24 files,
  93 tests. Dashboard lint and TypeScript checking passed; the production build
  also passed during this extension's verification.
- The complete Chromium `dashboard.spec.ts` browser spec passed: 8 tests,
  including pending-invitation acceptance, persisted onboarding completion, and
  workspace overview routing. API responses were deterministic fixtures; this
  verifies browser behavior, not live-provider or production authentication.
- Ruff lint/format and Pyright passed for the API workspace.
- The local Compose database advanced online to migration
  `c1d2e3f4a5b6`; all 7 existing memberships received completion timestamps.
- Offline SQL rendering remains unsupported by the pre-existing
  `c9d8e7f6a5b4` migration, which uses a live database bind. The actual online
  Compose migration completed successfully.

## Owner workspace provisioning extension

Verified users start at the standalone `/onboarding` entry and choose an
individual or organization workspace. New owners continue at
`/onboarding/{workspaceSlug}` in a separate, resumable, progress-tracked setup
experience rather than the dashboard. It covers profile, preferences, an
explicit team decision, a first workspace project, infrastructure choice,
source connection, destination, pipeline, review, and completion. Existing
source, storage, and pipeline forms are reused only inside an onboarding-only
shell without dashboard navigation.

Projects are persisted in the workspace-scoped `projects` table and exposed
through owner-create and workspace-authorized list APIs. The review readiness
endpoint now requires a valid workspace profile, owner membership, saved
preferences, team decision, first project, infrastructure choice, and a tested
source or explicit source skip. Destination and pipeline may be skipped
explicitly. Provider selection records the intended first-destination provider;
it does not provision cloud infrastructure. Existing source onboarding still
saves a source before testing, marks it connected only after a successful API
test, and leaves failures pending for retry or skip. The legacy dashboard
onboarding route redirects to the standalone flow, and completion remains
audited and server-guarded. Invited-member onboarding remains distinct.

See [ADR-029](../architecture/decisions/ADR-029-owner-workspace-provisioning.md)
and [flow 24](../../flowcharts/24-phase04-workspace-provisioning.md).

## Project and environment management extension (2026-12-16)

Workspace projects now have project-level admin/editor/viewer grants, edit,
archive/restore, explicit permanent deletion, and workspace-wide dashboard
selection. Project creation and migration backfill create development,
staging, and production environments. Environment configuration rejects
sensitive-looking keys; environment variables use the existing encryption
service and are write-only. CPU, memory, storage, and concurrent-run limits are
validated and persisted.

Migration `b1c2d3e4f5a6` was applied to the local Compose database and
`alembic check` reports no schema drift. The database currently contains no
projects, so the existing-project backfill matched zero rows. Full API tests
passed (623 passed, 17 skipped); the dashboard suite passed 212 tests across 50
files, and dashboard lint, typecheck, and production build passed. API Ruff,
formatting, and Pyright passed.

The project selector is browser context only: existing pipelines and other
workspace resources are not project-scoped. The persisted resource limits are
not enforced by the current executor, environment secrets are not injected
into jobs, and no infrastructure is provisioned. These boundaries are
documented in [ADR-047](../architecture/decisions/ADR-047-project-environments-and-access.md);
they are not represented as delivered execution behavior.
Verification on 2026-12-09:

- `uv run pytest`: 402 passed, 8 infrastructure-dependent tests skipped, and
  70.58% total coverage (above the 70% gate). The skipped checks require
  unavailable local PostgreSQL, MySQL, MongoDB, Redis, MinIO, or Qdrant.
- `uv run pyright`, and focused Ruff lint/format checks for the changed API
  modules and tests: passed.
- Dashboard lint and typecheck passed; the complete unit suite passed with
  100 tests across 24 files; the production build passed.
- The owner provisioning Playwright acceptance passed in Chromium. It verifies
  the preference save, explicit invitation skip, source creation and successful
  connection test, readiness, completion, and dashboard entry. The browser test
  uses deterministic API fixtures; the final dashboard layout has no horizontal
  overflow at 390px or 1440px.

This evidence verifies the local implementation, not live external-provider
callbacks or authenticated production acceptance. Those remain tracked as
external Phase 03/04 work.

## Standalone onboarding rebuild verification

The verified-user entry and expanded owner setup are implemented outside the
dashboard shell. The legacy dashboard onboarding route redirects to standalone
setup; source, storage, and pipeline forms use an onboarding-only shell. Project
and infrastructure readiness are enforced by the API, while destination and
pipeline steps support explicit persisted skips.

Verification for this rebuild:

- Full dashboard unit suite: 210 passed across 49 files. Dashboard lint,
  typecheck, and Prettier checks passed.
- Dashboard production build passed and emitted standalone source, storage, and
  pipeline onboarding routes.
- The owner-provisioning Chromium Playwright scenario passed with deterministic
  API fixtures. The full 138-test cross-browser Playwright matrix was not
  completed after its first, unrelated auth-layout test passed; a live
  authenticated onboarding flow remains unverified.
- Focused project and onboarding API suite: 16 passed. The project tests also
  passed in the repeated full Python run.
- Repository-wide Python checks remain environment/order-sensitive. The
  coverage-enabled `uv run pytest` run reported 689 passed, 25 skipped, and one
  failure,
  `packages/shared/tests/test_config.py::test_development_defaults_are_safe`
  (70.77% coverage); it passed in isolation
  and with the API/shared test subset. The full `uv run pytest --no-cov -q` run
  reported 695 passed, 25 skipped, and one failure,
  `tests/unit/test_auth_logout.py::test_api_logout_revokes_provider_sessions`,
  which fails in isolation because Redis at `localhost:6379` is unavailable.
  The skipped integration cases require unavailable local services or explicit
  acceptance flags.
- Focused API Ruff lint/format and source Pyright passed with zero diagnostics;
  `uv run alembic heads` reports the single current head `f0e1d2c3b4a5`.

The browser acceptance verifies the local flow, not live production
authentication, external-provider callbacks, or cloud resource provisioning.
Those limits and the broader Phase 04 acceptance gaps remain open.

## Workspace and organization management extension (2026-12-15)

Workspace settings now support individual and organization profiles, usage
limits and current usage, member administration, ownership transfer,
suspend/reactivate, and soft deletion. Verified invitees can reject invitations;
workspace activity remains available through the existing audited activity
history. Workspace selection continues to use the existing membership-scoped
switching flow and API tenant boundary.

Verification:

- Full Python suite: 687 passed, 25 environment/opt-in integration checks
  skipped, 71.10% coverage. Full dashboard suite: 209 passed across 49 files.
- Dashboard production build, lint, typecheck, and Prettier for all
  workspace-related files passed. Repository-wide Prettier still flags six
  dashboard files outside this workspace feature.
- Repository-wide Ruff check/format and Pyright passed. Alembic upgrade SQL
  rendered through current head `f0e1d2c3b4a5`; the local Compose database was
  upgraded from `ad16e5f6a7b8` through that head. Alembic detected no schema
  drift; all 13 pre-existing workspaces are individual and both owner-only
  lifecycle permissions are assigned. API health returned HTTP 200.

This verifies the local implementation and database migration. It does not
claim production deployment or live production authorization/provider
acceptance.
