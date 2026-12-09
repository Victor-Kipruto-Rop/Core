# Core asset catalog

## Generation

`apps/dashboard/scripts/export-brand-assets.mjs` reads the canonical brand
manifest and uses the dashboard's installed Playwright/Chromium dependency to
render PNG files. It also writes the PWA manifest and generated Keycloak
FreeMarker fragments. Regenerate with:

```bash
pnpm --filter @platform/dashboard brand:assets
```

Do not install an additional image library for this workflow. The resulting
assets are checked in and used by the dashboard and Keycloak themes; the
Docker build copies `packages/shared` so the dashboard can import the same
manifest.

## Dashboard and public assets

Files live under `apps/dashboard/public/branding/`; the app manifest is
`apps/dashboard/public/manifest.webmanifest`.

| Asset group | Files |
| --- | --- |
| Symbol | `core-icon.svg`, `core-icon-black.svg`, `core-icon-white.svg`, `core-logo.svg`, `core-logo-black.svg`, `core-logo-white.svg` |
| Wordmark | `core-wordmark.svg`, `core-wordmark-black.svg`, `core-wordmark-white.svg`, `core-wordmark-black.png`, `core-wordmark-white.png` |
| Lockups | `core-with-descriptor.svg`, `core-with-motto.svg`, `core-stacked.svg` and black/white PNG counterparts |
| Favicon | `favicon.svg`, `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `favicon-48x48.png` |
| Installed app | `icon-192.png`, `icon-512.png`, `maskable-icon-512.png`, `apple-touch-icon.png` |
| Sharing | `og-image-dark.png`, `og-image-light.png` |

The manifest exposes application name, descriptor, start URL, scope, theme and
background colors, plus any-purpose and maskable icon declarations. The root
metadata only emits absolute canonical and social image URLs when
`NEXT_PUBLIC_APP_URL` is configured. Do not hardcode a production origin.

## Identity-provider assets

- `infrastructure/keycloak/themes/core/login/components/brand-symbol.ftl` and
  `brand-copy.ftl` are generated from the same manifest.
- Login image variants are under
  `infrastructure/keycloak/themes/core/login/resources/img/`.
- The email theme uses the PNG wordmark under
  `infrastructure/keycloak/themes/core/email/resources/`, because inline SVG
  support is inconsistent across email clients.
- Email copy is generated under `email/html/brand-copy.ftl`.

The renderer output is verified for expected PNG dimensions and ICO frames by
`make brand-check`. Use `core-wordmark-black.png` in email and do not replace
it with inline SVG.
