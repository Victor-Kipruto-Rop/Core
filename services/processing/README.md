# Processing

Phase 07 owns repeatable normalization, transformation and data-quality processing
after connector or pipeline ingestion.

- Polars applies validated transformation operations.
- DuckDB provides in-memory tabular profiling.
- Processing runs and quarantine records persist in PostgreSQL.
- Valid and quarantined JSON is stored through the existing object-store boundary.
- Invalid records are retained with their failed quality rules; they are never
  silently dropped.
- Arbitrary user code is not accepted or executed.
