# ADR-007: Observability Strategy

- Status: Proposed future strategy; Phase 01 logging foundation accepted
- Context: Future tracing and metrics require consistent correlation.
- Decision: Emit UTC-stamped JSON logs outside development and readable text locally. Include service name, environment and a validated per-request correlation ID. Redact configured credentials from messages and stack traces. Defer OpenTelemetry, Prometheus, Loki, Tempo and Grafana.
- Alternatives: Third-party SaaS logging; no correlation IDs.
- Consequences: Future monitoring integrations can adopt stable log conventions. Log formatting is centralized in `platform_shared`; request payloads are not logged.
- Constraints: Do not claim centralized observability exists.
