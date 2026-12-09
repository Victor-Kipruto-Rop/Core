# Frontend testing

## Commands

From the repository root:

```bash
pnpm --filter @platform/dashboard lint
pnpm --filter @platform/dashboard typecheck
pnpm --filter @platform/dashboard test
pnpm test:e2e
pnpm --filter @platform/dashboard build
```

Install Playwright Chromium once per local machine with:

```bash
pnpm --filter @platform/dashboard exec playwright install chromium
```

CI installs Chromium with operating-system dependencies before running the
browser suite.

## Test layers

- Vitest and Testing Library cover focused component, permission and
  notification behavior.
- Playwright validates entry and workspace UI states using explicit test-only
  API fixtures. Axe scans the tested views; mobile checks include a narrow
  viewport and horizontal-overflow assertion.
- Production build and static checks validate the application bundle and
  strict TypeScript.
- Backend tests validate authorization and API contracts independently.

Playwright fixtures are synthetic test inputs and must remain isolated from
production-facing views. A passing fixture-backed browser test is not evidence
of live identity-provider login or live API authorization.

## Authenticated acceptance

The configured local Keycloak realm currently rejects the dashboard callback
URL. Until its client redirect URI is updated in the running realm, verify
only signed-out and fixture-backed UI behavior. Do not claim authenticated
browser acceptance. After the realm configuration is corrected in a
disposable development environment, test PKCE callback, workspace selection,
protected pages, workspace switching, session expiry and logout against real
API responses.
