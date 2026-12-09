# Core branding

The canonical identity and logo geometry live in
[`brand.json`](../../packages/shared/src/platform_shared/brand.json). Python
loads it through the shared package and the dashboard imports the same JSON;
Keycloak FreeMarker fragments and image assets are generated from it.

- Name: **Core**
- Descriptor: **The Unified Data Platform**
- Motto: **From data to intelligence.**
- Marketing message: **Connect your sources. Orchestrate your pipelines.
  Transform your data into actionable intelligence.**
- Geometry: outer `M50 8 L87 29 V71 L50 92 L13 71 V29 Z`, inner
  `M50 30 L68 40 V60 L50 70 L32 60 V40 Z`, stroke width 7.

Use the React components in `src/components/branding/brand-logo.tsx` for UI.
Use semantic shared tokens from `packages/ui/src/tokens.css`; do not duplicate
logo geometry or introduce a second theme provider. The generated light/dark
SVG and PNG lockups, favicons, PWA icons and social previews live under
`apps/dashboard/public/branding`.

Run `pnpm --filter @platform/dashboard brand:assets` to export the web assets
and Keycloak theme fragments. Run `make brand-check` to validate manifest
consistency, raster dimensions, metadata, theme references and the Docker
build's shared-manifest copy. See the [brand guide](../branding/README.md) for
the complete asset list and rollout limits.
