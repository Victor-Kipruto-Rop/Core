# ADR-023: Processing and Quality

- Status: Accepted
- Context: Phase 07 needs repeatable transformation and quarantine behavior after
  ingestion, without allowing user-provided code or silently dropping invalid records.
- Decision: Use Polars for typed in-memory transformations and DuckDB for
  repeatable tabular profiling. Persist processing contracts and quality rules
  in each run. Store valid and quarantined JSON through the existing local object
  store, record every quarantine failure in PostgreSQL, and create dataset versions
  only for valid output.
- Alternatives: Unstructured Python functions; dropping invalid records; storing
  only aggregate counts.
- Consequences: Valid and invalid data are reproducible and inspectable. Pipeline
  processing nodes execute through the existing Dagster task boundary. Storage
  backends remain workspace-scoped and future cloud-object integrations can replace
  the local store without changing run contracts.
