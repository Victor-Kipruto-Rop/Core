# Phase 09: Data Catalog and Metadata Management

## Objective

Provide a workspace-scoped, searchable catalog for real datasets produced by the
existing ingestion, processing, pipeline, and storage workflows. The catalog
must preserve schema/version history and expose lineage only when supported by
recorded execution metadata.

## Scope

- Dataset business descriptions, business domains, tags, and classifications.
- Dataset schemas derived from actual processed records and stored with each
  immutable dataset version.
- Workspace-isolated catalog search and filters, including schema field names.
- Dataset profiling and sensitive-data classification based on stored data,
  without exposing record values in catalog responses or logs.
- Provenance-backed dataset and column lineage derived from actual runs,
  manifests, and version relationships.
- A searchable business glossary and links between glossary terms and catalog
  assets.
- Dashboard catalog discovery, dataset details, governance metadata editing,
  lineage, and quality/profile views connected to the API.
- RBAC, audit history, database migrations, automated tests, flowcharts, and
  verification evidence.

## Architecture constraints

- `Dataset.workspace_id` remains the tenant boundary. Every catalog query,
  mutation, and related-resource lookup must include it.
- Existing `Dataset` and `DatasetVersion` remain the canonical catalog assets;
  do not create duplicate catalog copies of dataset metadata.
- Schema snapshots must be inferred from real valid processed records, never
  fabricated or left as an empty placeholder when records are available.
- Do not return or log source record values through catalog metadata, profile
  summaries, search results, or lineage responses.
- Lineage edges must be traceable to persisted processing or pipeline/storage
  execution records. Do not infer or invent upstream datasets.
- Keep database access behind the API and use the existing typed dashboard
  client and workspace capability checks.

## Current implementation

- Dataset schema inference now records JSON Schema metadata for processed
  records on both the dataset and its immutable version.
- Dataset metadata has business domain and normalized catalog tags.
- Workspace-scoped catalog search covers names, descriptions, domains, tags,
  and schema text, with a stored PostgreSQL full-text vector and GIN index,
  plus domain/classification/status filters.
- A `datasets.update`-protected catalog metadata endpoint audits changed field
  names without logging metadata values.
- Processing stores version-specific field presence, null counts, non-null
  counts, and observed types without returning record values.
- The dashboard exposes a permission-gated catalog route, metadata editor, and
  latest-version profile summary.
- Field-name-based restricted-classification suggestions are explicitly
  advisory. `datasets.update` users can review and override field
  classifications; decisions are persisted per workspace/dataset/field and
  audited without logging classification values.
- A searchable, workspace-scoped business glossary supports create, update,
  delete, and dataset/field links. Dataset links are workspace-checked and
  field links must match the registered schema.
- Lineage includes recorded data sources, completed processing runs matched to
  version output, linked pipeline runs, recorded version manifests, and
  explicit processing rename/cast column relationships. Storage paths and
  source record values are not returned.
- The dashboard provides a glossary route with search, dataset/field links,
  create/edit/delete actions, loading/error states, and a field-classification
  review control on dataset details.

## Verification state

**Status: COMPLETED.** Every mandatory acceptance item is verified; see the
[Phase 09 checklist](./PHASE_09_CHECKLIST.md).

Verification evidence:

- Python suite: **423 passed, 7 host-service skips**. The dedicated Compose
  integration run (`make test-integration`) passed **8/8** tests. The
  PostgreSQL-backed catalog authorization test passed against the active
  database and rolls back all fixture data.
- Dashboard unit suite: **130 passed**. Playwright browser acceptance passed
  **8/8** across Chromium and Firefox for schema-field catalog search, metadata
  editing, profile/lineage rendering, classification review, glossary
  create/search/edit/delete, and read-only controls. The browser test uses
  API fixtures; API persistence and authorization are exercised separately
  against PostgreSQL.
- Pyright, Ruff lint/format, dashboard typecheck/lint/Prettier, and production
  build pass.
- Performance acceptance uses **50,000 datasets and 50,024 versions in one
  workspace**. With five warmups and 40 measured API requests, a page-size-25
  schema-field search measured **256.2 ms p95** (limit: 500 ms), while the
  version/profile endpoint for a dataset with 25 versions measured **13.0 ms
  p95** (limit: 250 ms). All benchmark fixtures were inserted in a transaction
  that was rolled back.
- The PostgreSQL-backed role/tenant test exercises reader and editor roles in
  two workspaces through the FastAPI HTTP surface. It verifies read/write
  permissions, audit fields, foreign-workspace dataset and glossary-link
  rejection, and empty workspace-scoped search results. The test injects
  verified test principals; OIDC token validation remains covered by the
  authentication phase.

Alembic revision `a6b7c8d9e0f1` includes the additive governance/glossary
migration. Dagster-owned storage tables (`runs`, `snapshots`, `run_tags`, and
others) are now excluded from Core schema comparison; the current persistent
database check reports no new upgrade operations. Those unrelated tables were
not altered, and no catalog table/index drift was detected.
Classification suggestions inspect field names only and are not guarantees
that unmatched fields are safe.

## Related architecture

- [ADR-030: Phase 09 catalog metadata and discovery](../architecture/decisions/ADR-030-phase-09-data-catalog.md)
- [Catalog discovery flow](../../flowcharts/52-phase09-catalog-discovery.mmd)
- [Catalog discovery preview](../../flowcharts/52-phase09-catalog-discovery.md)
- [Implementation tracker](./IMPLEMENTATION_TRACKER.md)

## Catalog discovery preview

```mermaid
flowchart LR
    member[Workspace member] -->|datasets.read| dashboard[Data catalog dashboard]
    dashboard -->|workspace-scoped query| api[FastAPI catalog API]
    api -->|tenant predicate + filters| database[(PostgreSQL)]
    database --> datasets[Dataset metadata]
    database --> schemas[Dataset and version schemas]
    database --> search[GIN full-text index]
    database --> glossary[Workspace glossary terms]
    datasets --> search
    schemas --> search
    glossary --> search
    search --> api
    api -->|ranked metadata only| dashboard

    editor[Authorized catalog editor] -->|datasets.update| mutation[Metadata update API]
    mutation -->|workspace-scoped update| datasets
    mutation --> audit[Audit field names only]
    mutation --> dashboard

    processing[Validated processing output] -->|infer schema; no record values| schemas
    profile[Safe versioned profile] -->|field counts and types only| dashboard
    dashboard -->|datasets.update; reviewed override| classifications[Field classifications]
    classifications -->|field-name suggestions are not verdicts| dashboard
    editor -->|datasets.update| glossary_edit[Glossary create, edit, delete]
    glossary_edit -->|workspace-scoped; field links validated| glossary
    glossary -->|searchable terms and definitions| dashboard

    data_source[Recorded data source] -->|Dataset.data_source_id| datasets
    pipeline_run[Recorded pipeline run] -->|DatasetVersion.pipeline_run_id| version[Dataset version]
    processing_run[Completed processing run] -->|output URI matches version URI| version
    processing_run -->|explicit rename/cast contract| columns[Column lineage]
    version -->|recorded manifest reference| manifest[Version manifest node]
    version -->|version_of| datasets
```
