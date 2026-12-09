# ADR-022: Canonical Core brand system

- Status: Accepted
- Date: 2026-03-19

## Context

The approved product identity is Core, descriptor **The Unified Data
Platform**, motto **From data to intelligence.** Dashboard, backend metadata,
Keycloak themes, email and public assets need consistent copy and geometry.
At the same time, changing protocol or persistence identifiers as a branding
operation would create compatibility and data risk.

## Decision

Keep the canonical human-facing identity, asset paths and logo geometry in
`packages/shared/src/platform_shared/brand.json`. Load it from the Python
shared package and dashboard; generate raster assets, PWA metadata and
Keycloak FreeMarker fragments from that source. Store generated production
assets with the source so builds do not need image tools. Validate consistency
through `make brand-check` in CI.

Use the shared UI semantic tokens for theme colors. Keep one existing
`next-themes` provider and preserve its storage contract. Use an optional
`NEXT_PUBLIC_APP_URL` for absolute canonical and social metadata; do not
invent or hardcode a production domain. Email uses PNG rather than inline SVG
for broader client compatibility.

Preserve realm/client IDs, issuer paths, API audiences/routes, database and
bucket names, Compose service identifiers, environment-variable names,
callback URLs and stored preferences. Update human-facing display values
without mutating a live Keycloak realm through an unreviewed full import.

## Consequences

- UI, API metadata and generated themes share a single source for Core copy
  and logo geometry.
- Raster assets are reproducible with the existing Playwright dependency and
  validated for dimensions and file structure.
- Production domains, live identity-provider configuration, external OAuth
  provider displays, email deliverability and legal approval remain explicit
  rollout responsibilities.
- The brand description expresses product direction and must not be used to
  imply that deferred features are implemented.

## Verification

The implementation audit and outstanding external checks are tracked in the
[Core branding report](../../branding/COMPLETION_REPORT.md).
