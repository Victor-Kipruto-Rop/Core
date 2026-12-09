# ADR-019: Phase 05 Connector Runtime

- Status: Accepted
- Context: Phase 05 needs a common, tenant-aware boundary for source testing, schema discovery,
  preview and extraction without coupling source adapters to API persistence.
- Decision: Implement typed connector contracts, configuration schemas and explicit capabilities
  in the API connector package. Resolve external secrets only from encrypted workspace credentials.
  Persist schema, run, batch, checkpoint, raw-manifest and webhook receipt metadata in PostgreSQL.
  Commit each batch and its checkpoint atomically; use idempotent inserts/upserts and reject
  overlapping manual runs for a source.
- Storage: Use the configured local raw-object root with content checksums and private file
  permissions. The S3 connector is a source adapter, not the raw-store backend.
- Scope: Phase 05 sync runs execute in the API request lifecycle. Scheduling/DAG execution remains
  a Phase 06 concern. Google Drive stays planned until OAuth scopes, refresh/token lifecycle and
  quota handling are implemented.
- Consequences: Connectors can be registered and tested independently, and unsupported incremental
  modes are rejected instead of silently claiming capability. Local raw storage requires a
  persistent protected mount in deployments. External databases and S3-compatible services still
  need integration testing in their target environments.
- Alternatives: Connector-specific API endpoints; storing plaintext credentials in source
  configuration; marking all connectors incrementally capable; writing raw data only to the
  relational database.
