# Live dashboard visual and interaction parity report

Current reconciliation (2026-12-09): the local Keycloak callback blocker in
the original limits below was resolved in later verification. Full authenticated
workspace-route acceptance and external social-provider paths remain open; see
the [remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

## Implemented

The authenticated `/w/{workspaceSlug}` shell now follows the public `/demo` layout: compact grouped sidebar, workspace selector, short header with search/theme/account controls, dense page spacing, eight overview metric positions, two charts, recent pipeline runs, audit trail, and responsive navigation. The theme tokens and branding are shared. The same resource table component now offers table and grid views. Future navigation is visibly disabled, and three metric positions identify unavailable future-phase services.

Live values come only from authorized APIs. Five overview metrics use the workspace summary endpoint. Activity and outcome charts use the latest audit and pipeline-run pages and label that limited scope. Recent rows link to live resources. Restricted, loading, error and empty states remain. Existing metadata, connector operations, pipeline validation/publish/run/schedule controls, and workspace permissions are preserved.

A visual pipeline builder on pipeline details creates an immutable version through the pipeline API. It offers only backend-supported task types and requires an authorized source ID for source tasks; backend validation and publishing remain separate. Creating a data source opens its real operations drawer for connection testing, discovery, preview and sync where supported.

## Limits

This is not complete feature parity with the browser-local demo. Knowledge bases, documents, alerts, AI playground, notifications, billing and other future services lack production APIs in the active phase, so the live dashboard does not simulate them. The pipeline builder covers the supported Phase 06 task subset, not Phase 14's full visual builder specification. A later local Keycloak callback passed, but authenticated acceptance of all active workspace routes and external provider paths is still open. Fixture-backed browser tests verify rendering and API binding, but cannot substitute for live service verification.

## Verification

| Check | Result |
| --- | --- |
| Frontend lint and TypeScript | Passed after changes |
| Frontend unit tests | 27 passed in 9 files, including table/grid behavior |
| Fixture-backed live browser checks | Overview API data and visual parity, mobile navigation and accessibility, command search and workspace switching passed |
| Visual builder browser check | API version creation passed |
| New source browser check | Real operations drawer opened after API creation |
| `NEXT_DIST_DIR=.next-final NODE_OPTIONS='--max-old-space-size=2048' pnpm build` | Passed after final builder changes |
| Full Playwright suite with isolated `.next-e2e` build directory | 12 passed in Chromium: 7 live dashboard checks and 5 demo checks |
| Focused event-task browser check after final builder extension | Passed; serialized `event.emit` configuration reached the real pipeline-version API route |

The [live overview screenshot](../frontend/screenshots/live-overview-desktop.png) was captured by the fixture-backed browser test. See [ADR-019](../architecture/decisions/ADR-019-live-dashboard-visual-parity.md) and [flowchart](../../flowcharts/18-phase04-live-dashboard-visual-parity.md).

Browser verification uses a fresh localhost development server and a dedicated `.next-e2e` directory. A prior attempt to run `next start` against the repository's standalone output returned HTTP 400 for static assets; this was a test-server configuration issue, not accepted as a passing result. CI now builds before the browser suite, and the separate browser directory prevents build-artifact mixing.

The final standard `.next` build compiled but lost files during standalone tracing while the shared build directory was in use. Repeating the build in `.next-final` passed. The dedicated build output is ignored by `.gitignore`.

