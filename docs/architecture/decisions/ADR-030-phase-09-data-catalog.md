# ADR-030: Phase 09 catalog metadata and discovery

- Status: Accepted
- Date: 2026-12-09

## Context

The platform already persists workspace-owned `Dataset` records and immutable
`DatasetVersion` snapshots, but catalog search and business metadata are
missing. Processing currently stores an empty schema even when valid output
records are available. Duplicating those entities into a separate catalog
would create competing sources of truth and complicate tenant isolation.

## Decision

- Extend `Dataset` with catalog-only business domain and normalized tags;
  continue to use its existing description and classification fields.
- Keep schema history on `Dataset` and `DatasetVersion`. Infer schemas from
  valid processed records without persisting record values.
- Use a PostgreSQL stored generated `tsvector` and GIN index over dataset
  name, description, domain, tags, and schema metadata. Catalog queries also
  apply the workspace predicate before pagination and ranking.
- Use the existing `datasets.read` and `datasets.update` permissions. Audit
  metadata changes by field name only; do not copy field values into audit
  logs.
- Persist field-level classification decisions separately from field-name
  suggestions. Suggestions are conservative hints, never a safety verdict;
  workspace-authorized users must review and may override them.
- Store glossary terms and dataset/field links as workspace-scoped records.
  Search terms and definitions with a stored generated search vector; validate
  all dataset and field links against the same workspace and registered schema.
- Expose lineage only from recorded source, pipeline, processing, version,
  manifest, and explicit transformation relationships. Never infer lineage
  from dataset names or schema resemblance.

## Consequences

- The dataset model remains the catalog source of truth, and processing
  versions preserve schema evolution alongside their output.
- Search results are ranked using PostgreSQL text search and require a
  database migration to install the index.
- Searchable schema metadata contains field names and types, not record
  samples. Access remains permission-gated because field names may themselves
  be sensitive.
- Profile summaries contain field counts and types, not record values.
- Field-name suggestions do not inspect values or guarantee that unmatched
  fields are safe. Classification decisions are explicitly reviewed.
- The lineage API hides storage paths and only emits explicit processing
  rename/cast mappings and persisted version relationships.
- Glossary and field-classification changes use the existing workspace
  permission boundary and field-name-only audit summaries.
