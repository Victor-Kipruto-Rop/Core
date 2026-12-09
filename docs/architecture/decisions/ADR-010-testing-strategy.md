# ADR-010: Testing Strategy

- Status: Accepted for Phase 01
- Context: Unit and infrastructure tests require distinct reliability properties.
- Decision: Use pytest with HTTPX ASGI transport for backend requests, Vitest/Testing Library for frontend behavior, and real isolated infrastructure for integration tests. PostgreSQL runs a query, Redis sends PING, MinIO performs authenticated temporary object operations, and Qdrant uses a temporary collection.
- Alternatives: Mock-only health tests; production infrastructure testing.
- Consequences: Backend request tests run without a background test-server thread. Real dependency failures are visible and unavailable infrastructure is skipped with a clear reason. Integration operations fail when a reachable service cannot perform the required work.
- Constraints: Integration tests must never modify production resources.
