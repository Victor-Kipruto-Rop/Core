# Phase 04 theme, branding, and notification report

## Implementation

The dashboard now uses centralized charcoal and white semantic tokens. New browser users receive dark mode; stored preferences continue to use the existing `next-themes` key, and system preference remains selectable. The Core hexagon is rendered in the sidebar, entry states, error and not-found pages, favicon, and PWA assets. The approved name remains Data Platform. No Keycloak theme files or email templates exist in this repository.

Historical branding wording above records the earlier Phase 04 state. Current
Core identity, assets, Keycloak themes and external rollout limits are
documented in the [branding completion report](../branding/COMPLETION_REPORT.md).

> Historical Phase 04 record: this report captured the implementation and approved name at that phase. The later Core rebrand is tracked separately in [the rebranding report](../branding/REBRANDING_COMPLETION_REPORT.md); this historical baseline is not retroactively restated.

The existing Sonner integration remains the only root toaster. `notify` adds typed options for actions, persistence, update, dismissal, deduplication, promise feedback, and safe API errors with sanitized correlation IDs. Existing implemented mutations for workspace creation, data source metadata, pipeline metadata, and pipeline versions continue to use one shared service. Read-only operations continue to use inline loading and retry states. See [coverage](../frontend/notification-coverage.md).

## Files and architecture

- Shared tokens: `packages/ui/src/tokens.css`; dashboard styling: `apps/dashboard/src/app/globals.css`.
- Branding: `apps/dashboard/src/components/branding/brand-logo.tsx`, `apps/dashboard/public/branding/`, and `apps/dashboard/public/manifest.webmanifest`.
- Feedback: `apps/dashboard/src/components/feedback/global-toaster.tsx`, `apps/dashboard/src/lib/notifications.ts`, and `apps/dashboard/src/lib/api/errors.ts`.
- Theme and root integration: dashboard providers and root layout.
- Architecture: [ADR-016](../architecture/decisions/ADR-016-dashboard-theme-and-feedback.md) and [flow](../../flowcharts/16-phase04-theme-brand-notification.md).

## Verification evidence

| Check | Result |
| --- | --- |
| Dashboard TypeScript check | Passed after final error/not-found branding edit |
| Dashboard ESLint | Passed after final error/not-found branding edit |
| Dashboard Vitest | 12 tests passed after final error/not-found branding edit |
| Production build | Passed after final error/not-found branding edit with one build worker (exit 0) |
| Playwright | Unavailable: `pnpm exec playwright` reports command not found |
| Authenticated browser and screenshots | Unverified: live Keycloak callback URI blocker from Phase 04 remains |
| Git status/history | Unavailable: the mounted `.git` directory is empty and `git status` reports not a repository |

Several builds failed intermittently during page collection with missing generated Next.js modules. The final rerun completed with exit 0. This instability should be watched in CI. `pnpm lint`, `pnpm typecheck`, and `pnpm test` all passed after the final edit; Vitest reported 12 passing tests.

## Acceptance assessment

Passed in implementation: dark and light tokens; persisted theme and system mode; Core symbol and application icons; central root toaster; typed success, error, warning, information, loading, promise, update, dismissal, action, deduplication, and safe API error mapping; coverage of all currently implemented dashboard metadata mutations. Automated tests cover safe error mapping, correlation ID sanitization, deduplication, actions, loading persistence and update.

Blocked or unverified: authenticated end-to-end workflows, actual screenshots, visual inspection of protected pages, responsive browser and assistive technology checks, live OIDC sign-in, and external Keycloak branding. These are not claimed complete. Future-phase operations (execution, indexing, uploads, monitoring, security administration) have no production controls or synthetic toasts.

## Outstanding work

Update the live Keycloak client callback allowlist, then run authenticated browser checks in both themes, verify mobile navigation and toast placement, and capture screenshots. A browser test dependency and browser runtime are needed for automated visual checks. No backend contracts were changed.
