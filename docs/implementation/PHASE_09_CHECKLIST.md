# Phase 09 acceptance checklist

Status values: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED`, and
`VERIFIED`. `IMPLEMENTED` means code exists; only `VERIFIED` means the listed
acceptance evidence has passed.

| ID | Requirement | Status | Evidence / remaining work |
| --- | --- | --- | --- |
| P09-01 | Dataset catalog metadata is workspace-scoped and reuses canonical dataset/version records. | VERIFIED | Workspace predicates are present on dataset and version reads/mutations; focused tests inspect generated SQL. Migration `a6b7c8d9e0f1` is applied, and PostgreSQL search verification ran in a rolled-back transaction. |
| P09-02 | Business description, domain, tags, and classification are manageable with RBAC and audit history. | VERIFIED | Chromium/Firefox workflows cover metadata editing and classification review. A real-PostgreSQL API acceptance test verifies reader/editor permissions and field-name-only metadata audit records. |
| P09-03 | Dataset and version schemas reflect actual processed records and retain version history. | VERIFIED | Incremental inference handles nested fields, nullable/mixed types, arrays, numeric promotion, and empty input. Processing and version-list tests verify schema snapshots differ across versions. |
| P09-04 | Search covers dataset metadata and schema fields with useful filters and bounded pagination. | VERIFIED | At 50,000 datasets and 50,024 versions in one workspace, a 25-row schema-field search had 256.2 ms p95 against a 500 ms limit. Search ran against PostgreSQL through the API; benchmark data was rolled back. |
| P09-05 | Dataset profiling records useful column statistics without returning raw values. | VERIFIED | Version profiles persist record/column counts, missing/null/non-null counts, schema, and observed types. Tests assert sensitive sample values are absent from returned profiles. |
| P09-06 | Classification identifies sensitive data and supports governed review/override. | VERIFIED | Browser review and PostgreSQL API acceptance verify authorized overrides. Suggestions remain conservative field-name hints, not safety guarantees; no field values are scanned. |
| P09-07 | Lineage uses only real source, processing, pipeline, manifest, and version relationships. | VERIFIED | Focused API tests verify recorded source/run/version edges, explicit column transformations, and that storage paths are not returned. Browser acceptance renders lineage from API-shaped data. |
| P09-08 | Business glossary terms are searchable and linkable to datasets/columns. | VERIFIED | Chromium/Firefox browser acceptance passes glossary create/search/edit/delete. PostgreSQL API acceptance verifies workspace-scoped CRUD; focused tests cover search, schema-link validation, and audit behavior. |
| P09-09 | Dashboard catalog, metadata editing, profiles, classification, and lineage use real API state. | VERIFIED | Eight Playwright cases pass across Chromium and Firefox, covering catalog schema search, dataset metadata editing, profile/lineage rendering, classification review, glossary lifecycle, and read-only controls. Browser API calls are fixture-backed; API persistence is verified separately against PostgreSQL. See [browser acceptance tests](../../apps/dashboard/tests/e2e/catalog.spec.ts). |
| P09-10 | API and UI enforce authorization, tenant boundaries, and safe metadata exposure. | VERIFIED | A PostgreSQL-backed HTTP acceptance test exercises reader/editor roles across two workspaces: allowed reads, denied writes, cross-workspace 403/404 responses, and isolation of dataset and glossary links. See [catalog RBAC integration test](../../apps/api/tests/test_catalog_rbac_integration.py). |
| P09-11 | Required unit, integration, performance, lint, type, and build checks pass. | VERIFIED | Python suite: 423 passed, 7 host-service skips; `make test-integration`: 8 passed. Dashboard unit suite: 130 passed; browser acceptance: 8 passed. Pyright, Ruff, dashboard typecheck/lint/Prettier, and production build pass. At 50,000 datasets, search p95 was 256.2 ms (500 ms limit) and version/profile-list retrieval p95 was 13.0 ms (250 ms limit). |
| P09-12 | Architecture, Mermaid, tracker, and completion evidence match shipped behavior. | VERIFIED | ADR, phase specification, checklist, tracker, Mermaid source, and preview reflect implementation and verification evidence. |

All mandatory Phase 09 requirements are verified. The historical schema check
found only Dagster-owned tables absent from Core ORM metadata; those tables are
now excluded from Core schema comparison, and the current persistent database
check reports no new upgrade operations. No catalog migration drift was
reported.
