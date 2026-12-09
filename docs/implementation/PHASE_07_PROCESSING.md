# Phase 07: Processing
- Objective: Add transformation and data quality workflows.
- Scope: Polars/DuckDB processing, validation and quarantine.
- Dependencies: Storage and connector foundations.
- Planned deliverables: Transformation contracts, quality rules and quarantine handling.
- Architecture references: Flowchart 01, ADR-010 and ADR-023.
- Testing: Fixture-based valid/invalid data and real storage flows.
- Acceptance: Invalid data is isolated and valid data is reproducibly transformed.
- Definition of done: Implemented and verified.
- Status: Completed for the local implementation slice.

## Implemented

- Added pinned `polars==2.2.0` and `duckdb==2.0.1` dependencies.
- Added typed transform contracts for rename, cast, filter, drop and fill operations.
- Added quality rules for required, email, regex, numeric bounds and allowed values.
- Added reproducible valid/quarantine JSON outputs with SHA-256 checksums.
- Added `processing_runs` and `quarantine_records` persistence.
- Added workspace API routes for processing runs and quarantine retrieval.
- Added `transform.map`, `transform.filter` and `quality.validate` pipeline task types.
- Added pipeline/Dagster execution integration that loads workspace ingestion payloads,
  processes records, persists quarantine rows and stores valid/quarantine JSON locally.
- Added an API-backed processing dashboard with JSON contract entry and quarantine review.
- Added an Alembic merge revision so the Phase 06 and Phase 07 migration branches
  form one current head: `a1b2c3d4e5f6`.

## Verification

- 149 backend tests pass with `--no-cov`; 6 host-infrastructure tests skip.
- Phase 07 processing and DAG tests pass: 25 tests.
- Focused Ruff and Pyright checks pass for processing, persistence and API modules.
- Alembic reports no migration drift.
- The migration was applied from the isolated API container and the database current
  revision is `a1b2c3d4e5f6`.
