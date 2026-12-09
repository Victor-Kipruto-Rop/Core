# Core brand guide

Core is **The Unified Data Platform**. Its motto is **From data to
intelligence.** This guide records the approved identity, implementation
surfaces, compatibility rules and rollout responsibilities.

## Source of truth

[`brand.json`](../../packages/shared/src/platform_shared/brand.json) is the
canonical brand manifest. It contains human-facing copy, the Core mark
geometry and the web asset registry. The dashboard and shared Python package
read it directly. Run the exporter to derive raster assets and Keycloak theme
fragments from the same data:

```bash
pnpm --filter @platform/dashboard brand:assets
make brand-check
```

Generated files are committed with their source manifest so production image
builds do not depend on running a browser or downloading assets. The
deterministic audit is also part of CI.

## Documents

- [Identity and usage](IDENTITY.md)
- [Asset catalog and generation](ASSETS.md)
- [Compatibility boundaries](COMPATIBILITY.md)
- [External migration and rollout](MIGRATION.md)
- [Surface coverage and open items](COVERAGE.md)
- [Verification instructions](TESTING.md)
- [Implementation and blocker report](COMPLETION_REPORT.md)

The architecture decision is [ADR-022](../architecture/decisions/ADR-022-core-brand-system.md),
and [flowchart 47](../../flowcharts/47-core-brand-source-of-truth.md) shows
the source-to-surface path.
