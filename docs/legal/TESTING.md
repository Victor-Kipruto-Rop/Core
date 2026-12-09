# Legal page verification

Run from `apps/dashboard`:

```bash
pnpm exec playwright test tests/e2e/legal-pages.spec.ts --config playwright.config.ts
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The Playwright suite starts a local dashboard server and exercises unauthenticated
routes. Its screenshots are in `docs/legal/screenshots/`. The status and exact
results are recorded in [the completion report](COMPLETION_REPORT.md).

Unverified: published-document rendering, PDF, version history, acceptance
persistence, social-provider acceptance and Keycloak required actions. No test
can truthfully mark these complete before approved content and an isolated
identity/database test environment exist.
