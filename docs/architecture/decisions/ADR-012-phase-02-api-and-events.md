# ADR-012: Phase 02 API and Event Foundation

- Status: Accepted
- Context: Resource APIs and future integrations require stable contracts and reliable mutation events.
- Decision: Expose versioned REST APIs, standardized response and error envelopes, workspace-scoped repositories and transactional outbox/audit records. Use Celery and Redis only for background transport and real diagnostics.
- Alternatives: Direct route database access; synchronous event publication.
- Consequences: Business mutations and events are atomically persisted and future consumers can apply idempotent at-least-once processing.
- Constraints: No Dagster, Kafka or pipeline execution claims are introduced.
