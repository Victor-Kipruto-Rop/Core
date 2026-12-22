# ADR-031: Phase 10 Monitoring Architecture

- Status: Accepted; completion verification remains in progress pending the final authenticated 24-hour logs browser check
- Context: Phase 10 adds operational telemetry without weakening workspace
  isolation or coupling application work to monitoring availability.
- Decision: Use Prometheus for bounded-cardinality metrics, OpenTelemetry
  Collector for log and trace export, Loki and Tempo for telemetry storage,
  Alertmanager for alert lifecycle management, and Grafana for operator
  dashboards. Keep workspace operational records in PostgreSQL and require
  workspace permissions for workspace views. Require platform-admin access for
  infrastructure telemetry and platform alert actions. Filter log and trace
  results by workspace at the API boundary; never add tenant, dataset, or
  record identifiers as metric labels. Persist alert actions and incident
  history in PostgreSQL. Monitoring exporters and storage remain on the
  internal Compose network, and telemetry export failures must not block
  ingestion or processing.
- Alternatives: Third-party hosted observability, workspace-labelled metrics,
  or direct browser access to telemetry backends.
- Consequences: Operators can inspect service health and SLOs while workspace
  users see only authorized operational data. Local telemetry retention is
  bounded by backend configuration. Workspace Loki queries use a bounded
  10-second timeout after live 24-hour query measurements exceeded the former
  five-second limit. Live authenticated verification of that final timeout
  change remains a completion gate; production deployment evidence is separate.
- Install the FastAPI HTTP span wrapper before the lifespan starts. The ASGI
  application may build its middleware stack for lifespan itself; wrapping it
  afterward can leave HTTP request spans uninstrumented. Keep database and
  logger startup in lifespan. Treat the log-export thread’s own diagnostics as
  local only so each export cannot generate another export.
