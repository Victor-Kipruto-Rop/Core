# Core brand verification

## Local checks

Run the deterministic asset and source audit:

```bash
pnpm --filter @platform/dashboard brand:check
make brand-check
```

To regenerate committed outputs from the canonical JSON before auditing:

```bash
pnpm --filter @platform/dashboard brand:assets
make brand-check
```

Relevant application checks:

```bash
pnpm --filter @platform/dashboard lint
pnpm --filter @platform/dashboard typecheck
pnpm --filter @platform/dashboard test
pnpm --filter @platform/dashboard build
uv run pytest \
  packages/shared/tests/test_branding.py \
  packages/shared/tests/test_config.py \
  packages/shared/tests/test_logging.py
uv run ruff check packages/shared/src/platform_shared
uv run pyright
docker compose config --quiet
```

CI regenerates the outputs after installing Chromium, then runs `make
brand-check` before the application build. The checker verifies canonical
asset paths, SVG geometry, raster dimensions, ICO PNG frames, PWA manifest
fields, dashboard metadata wiring, Docker packaging and generated Keycloak
theme source.

## What these checks do not prove

Static checks and fixture-backed tests do not activate a live Keycloak theme,
prove delivery/rendering in transactional email clients, verify external
OAuth consent screens, establish a public production origin, or establish
legal/provider approval. Record those as blocked until their owners provide
environment-specific evidence.
