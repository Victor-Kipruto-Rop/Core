# Phase 04 interactive dashboard demonstration report

## Scope

The [Core Enterprise DataOps reference](https://sites.google.com/view/coreenterprisedataopsragplatfo/full-page-embed) guided a compact grouped sidebar, header controls, eight overview metrics, two activity panels, recent runs, audit list, dense resource tables, and a three-panel AI playground. The result is a public `/demo` frontend demonstration. It retains Data Platform branding and keeps the authenticated `/w/{workspaceSlug}` routes on their existing API-backed path.

Historical branding wording above describes the report's original implementation.
The current approved brand is Core; see the [branding completion report](../branding/COMPLETION_REPORT.md).

> Historical Phase 04 record: the report predates adoption of Core as the product name. See [the rebranding report](../branding/REBRANDING_COMPLETION_REPORT.md) for the later branding state.

The demo provides browser-local example workspaces, persistence, resource views and editing, search, theme switching, notifications, onboarding, a seven-step source wizard, pipeline canvas and deterministic run scenarios, local dataset preview, lineage, monitoring charts, and illustrative AI conversation. Labels throughout identify the content as simulated. The browser holds no real connector credentials; source endpoints use `example.invalid`.

## Architecture and remaining scope

See [ADR-018](../architecture/decisions/ADR-018-isolated-dashboard-demonstration.md), [flowchart](../../flowcharts/17-phase04-isolated-dashboard-demo.md), and [frontend guide](../frontend/demo-dashboard.md). Future connector, execution, storage, monitoring, RAG, administration, and billing services remain out of scope. Their demo pages use generic example records or deterministic local interactions. This work does not close the inherited live Keycloak callback blocker for Phase 04 authenticated acceptance. Git metadata is unavailable in this workspace mount, so repository history and status could not be inspected.

## Verification

| Check | Result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed |
| `pnpm test` | 14 passed across 6 files |
| Prettier check for demo source, routes, browser tests and Playwright config | Passed |
| `pnpm build` | Passed; `/demo/[[...section]]` production route generated |
| Playwright demo browser suite | 5 passed in Chromium, including wizard persistence and workspace isolation, search/theme, desktop/mobile screenshots without page errors or horizontal overflow, simulated failure across alerts/logs, and every navigation route. The route sweep required a 180-second test limit for development-server compilation and finished in about 1.5 minutes. |

Screenshots: [dark desktop](../frontend/screenshots/demo-dark-desktop.png), [light desktop](../frontend/screenshots/demo-light-desktop.png), and [light mobile](../frontend/screenshots/demo-light-mobile.png). These were captured by Playwright after the activity chart rendered.

