# Phase 04: Frontend Dashboard

## Public legal route extension

`/legal`, `/privacy` and `/terms` now use a shared responsive public Core layout
and show an explicit unpublished status. The owner-supplied Privacy draft is
kept outside the public app until facts and legal approval are complete. See
[ADR-021](../architecture/decisions/ADR-021-legal-publication-gate.md) and the
[legal report](../legal/COMPLETION_REPORT.md). This extension is IN_PROGRESS.

## Objective and scope

Build an authenticated, accessible Next.js workspace dashboard backed by real API
responses. The dashboard owns navigation and presentation; the API remains the
authority for workspace membership and permissions.

## Implemented

- Responsive workspace shell, navigation, workspace picker, theme preference,
  command menu, help, settings and signed-out entry state.
- Server-side same-origin API proxy. It forwards the HttpOnly access-token
  cookie, restricts API path roots, checks same-origin mutating requests, adds
  correlation IDs, disables caching and returns sanitized upstream errors.
- Workspace-aware query keys and permission-aware navigation.
- Membership-aware dashboard entry, pending invitation review, and persistent
  per-membership onboarding with server-side authorization and audit events.
- Metadata views for data sources, connectors, pipelines and versions, pipeline
  runs and tasks, datasets and versions, audit logs, and workspace summary.
- Server-side pagination and search for data sources, pipelines and datasets;
  paginated browsing for runs and audit events.
- Explicit loading, empty, retry, error, access-denied and not-found states.
- API membership/permission enforcement, summary counts, and metadata response
  additions required by the dashboard.
- Focused entry-page and workspace-authorization tests.
- Capability-aware navigation and workspace-scoped command search for
  resources supported by real API endpoints.
- A centralized Sonner notification interface, shared design tokens, root
  loading/error boundaries, and reusable accessible chart/data-table states.
- Playwright/Axe browser coverage for fixture-backed workspace flows,
  permissions, responsive layout, theme switching and command search.
- Dashboard architecture, design-system, API/state, notification, testing and
  runbook documentation; CI installs Chromium and runs the browser suite.

Pipeline execution, connector operations, data previews/downloads, and other
future-phase actions are not presented as working controls.

## Verification

- Dashboard lint, TypeScript check, tests and production build pass.
- Python Ruff, Pyright and full pytest suite pass; four infrastructure checks
  skip when PostgreSQL, Redis, MinIO and Qdrant are unavailable.
- Browser inspection confirms the signed-out entry page. Sign-in reaches the
  local Keycloak service but currently fails with
  `Invalid parameter: redirect_uri` for
  `http://localhost:3001/api/auth/callback`.
- The realm source now allows ports 3000 and 3001 for local dashboard callbacks.
  An already-imported Keycloak realm does not automatically adopt that file
  change; update/re-import the client configuration before retrying.

## Acceptance status

The implementation, static checks, production build and fixture-backed
Playwright/Axe suite (7 tests) are verified. The phase remains **Blocked**
because live OIDC callback/token issuance and authenticated workspace pages
have not passed browser end-to-end verification. Do not treat production login
or live API authorization as verified.

## Architecture references

- [ADR-003: Frontend workspace](../architecture/decisions/ADR-003-frontend-workspace.md)
- [ADR-015: Dashboard BFF and workspace authorization](../architecture/decisions/ADR-015-dashboard-bff-and-workspace-scope.md)
- [Phase 04 dashboard request flow](../../flowcharts/15-phase04-dashboard-request-flow.md)
- [Phase 04 architecture flowcharts 32–43](../../flowcharts/README.md)
- [ADR-028: Workspace entry, invitations, and onboarding](../architecture/decisions/ADR-028-workspace-entry-invitations-and-onboarding.md)
- [Workspace entry and invitation flow](../../flowcharts/23-phase03-workspace-entry-and-invitations.md)
- [Frontend documentation](../frontend/README.md)
- [Dashboard runbook](../runbooks/dashboard.md)

## Theme, branding, and notification extension

The Phase 04 shell now uses shared charcoal and white tokens, the Core symbol, and a single root toaster. See [ADR-016](../architecture/decisions/ADR-016-dashboard-theme-and-feedback.md), [frontend guidance](../frontend/design-system.md), and [flow](../../flowcharts/16-phase04-theme-brand-notification.md). This extension does not implement future phase operations.

The root layout suppresses attribute-only hydration warnings on `<body>` when
an external pre-hydration script adds its marker. The focused browser test
reproduced the reported `__processed_…` mismatch before the change and passed
after it; descendant hydration warnings remain enabled.

## Interactive demonstration extension

The public `/demo` route offers a reference-inspired dashboard with browser-local example data and deterministic interactions. It is separated from authenticated, API-backed workspace routes. See the [demo guide](../frontend/demo-dashboard.md), [ADR-018](../architecture/decisions/ADR-018-isolated-dashboard-demonstration.md), [flow](../../flowcharts/17-phase04-isolated-dashboard-demo.md), and [verification report](PHASE_04_DEMO_DASHBOARD_REPORT.md). Future phase operations remain pending.

## Live visual parity extension

Authenticated workspace pages now use the demo's compact sidebar, grouped navigation, header, page spacing and card styling. The overview matches the demo's metric, chart and list structure using authorized API responses. Future metrics are labeled unavailable and future navigation entries are disabled. See [ADR-019](../architecture/decisions/ADR-019-live-dashboard-visual-parity.md), [flow](../../flowcharts/18-phase04-live-dashboard-visual-parity.md), and the [verification report](PHASE_04_LIVE_VISUAL_PARITY_REPORT.md).

## Owner workspace provisioning extension

Workspace owners now receive a resumable provisioning wizard after workspace
creation. The flow saves a default source sync preference, records an explicit
team invitation/skip decision, and allows an optional source to be configured
and tested before review. Invited-member onboarding remains unchanged. Source
setup saves the source before testing because the connector test API operates
on persisted sources; a failed test leaves setup pending for retry or skip.

Readiness is computed by the API from the active workspace and owner
membership, saved preferences, an explicit team decision, and either a
successfully tested source or an explicit source skip. Completion remains
audited and server-guarded. Typed resumable state is stored in the reserved
`workspace.settings.workspace_setup` key and preserved during settings edits.
The saved sync preference is applied to source creation when the connector
supports it. See [ADR-029](../architecture/decisions/ADR-029-owner-workspace-provisioning.md)
and [flow 24](../../flowcharts/24-phase04-workspace-provisioning.md).

The owner may enter the data-source page before membership onboarding is
complete only through the wizard's `onboarding=1` route. API permissions remain
authoritative for source creation, credential use, and connection testing.
