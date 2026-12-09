# ADR-004: Local Development Infrastructure

- Status: Accepted for Phase 01
- Context: Local development needs real services for validation.
- Decision: Use PostgreSQL, Redis, MinIO and Qdrant with pinned images, Compose profiles, persistent named volumes, and an isolated internal network. Host-facing development endpoints bind to localhost only.
- Alternatives: External managed services; Dockerless local setup.
- Consequences: The full stack is reproducible while ordinary shutdown preserves data. Backend integration tests can run from a temporary API container attached to the same Compose network without exposing data services to the host.
- Constraints: In the current Compose topology, Docker does not activate loopback port bindings for services attached only to the `internal` network. Run infrastructure integration checks from an attached container; do not weaken network isolation or remove volumes to make host-run tests connect. Kubernetes, Kafka and complete observability stacks remain deferred.
