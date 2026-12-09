# Core branding implementation report

## Result

The repository now has a single Core identity manifest and derived dashboard,
API, Keycloak, email and public asset surfaces. The rebrand is source-complete
without changing persistence, protocol or deployment identifiers. Production
activation is **externally blocked**; repository changes alone do not update a
live Keycloak realm or provision an approved public domain.

## Delivered

- Canonical Core name, **The Unified Data Platform** descriptor, **From data
  to intelligence.** motto, product description, marketing message and logo
  geometry.
- Shared typed Python loader, dashboard React components and settings/API
  metadata using the same JSON source.
- Generated black/white SVG and PNG symbol, wordmark and descriptor/motto
  lockups; favicon, ICO, PWA/maskable/touch icons and dark/light social
  previews.
- Generated Keycloak login symbol/copy fragments and email-compatible PNG
  wordmark. Existing auth theme preferences and motion safeguards remain in
  place.
- Optional `NEXT_PUBLIC_APP_URL` canonical/social metadata, dashboard Docker
  packaging of the shared manifest, and a deterministic asset audit exposed
  as `make brand-check` and CI validation.
- Brand coverage, identity, asset, compatibility, migration, testing and
  completion documentation, plus an architecture decision and source/preview
  flowchart.
- Compatibility-sensitive realm/client IDs, API routes/audiences, database,
  bucket, service and persisted preference identifiers are retained.

## External blockers

- A production public origin and approved domain have not been supplied.
- The checked-in realm export and theme files do not update the already
  imported live Keycloak realm. Theme activation and authorized OAuth callback
  flows require a controlled environment and owner verification.
- Real email-client rendering/delivery, sender authentication, Google/GitHub
  provider branding and legal approval require external systems and owners.

No persistent data was migrated, volumes reset, theme deployed, live realm
re-imported or external OAuth flow exercised for this change.

## Verification

- `make brand-check` passed after asset regeneration.
- Dashboard lint passed.
- Dashboard 65 unit tests passed.
- Dashboard production build passed.
- Dashboard TypeScript typecheck passed.
- Shared branding, settings and logging tests: 10 passed.
- Shared Ruff and Pyright checks passed.
- `docker compose config --quiet` passed.
- Chromium Playwright dashboard and legal flows passed in the clean rerun.
- Firefox Playwright rerun passed all runnable dashboard, demo and legal routes
  except a long-page mobile screenshot that exceeded Firefox's image dimension
  limit. The test now captures the viewport instead of a full-page image.

Live Keycloak, approved public-origin metadata, real transactional email,
Google/GitHub provider branding and production deployment remain unverified
external blockers. See [TESTING.md](TESTING.md) for command details and
the limits of static/fixture evidence.
