# Dashboard

The dashboard is a Next.js App Router application for workspace-scoped
metadata management. The FastAPI service remains authoritative for identity,
membership, authorization and persisted state.

## Development

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @platform/dashboard dev
```

The dashboard defaults to `http://localhost:3000`. Configure the public API
base URL and server-side API origin through the root environment template; do
not add secrets or bearer tokens to browser-exposed variables.
If another local service occupies that port, set `DASHBOARD_PORT` (the current
development instance in this workspace uses port 3001).

The public `/demo` route is available without signing in. It uses simulated,
browser-local data only and cannot access real workspaces or backend resources.

## Quality checks

```bash
pnpm --filter @platform/dashboard lint
pnpm --filter @platform/dashboard typecheck
pnpm --filter @platform/dashboard test
pnpm test:e2e
pnpm --filter @platform/dashboard build
```

Playwright uses deterministic test-only API fixtures and a separate Next.js
build directory. Those fixtures validate UI behavior; they are not production
or operational data. To run locally, install the Chromium browser with
`pnpm --filter @platform/dashboard exec playwright install chromium`.

## Architecture and support

- [Frontend architecture](../../docs/frontend/architecture.md)
- [Design system](../../docs/frontend/design-system.md)
- [API and query state](../../docs/frontend/api-and-state.md)
- [Notifications](../../docs/frontend/notifications.md)
- [Testing](../../docs/frontend/testing.md)
- [Dashboard runbook](../../docs/runbooks/dashboard.md)

Live authenticated browser acceptance remains blocked until the configured
Keycloak client accepts the local callback URL. See the [Phase 04 report](../../docs/implementation/PHASE_04_COMPLETION_REPORT.md).
