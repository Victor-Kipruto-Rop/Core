# ADR-001: Monorepo Architecture

- Status: Accepted for Phase 01
- Context: Existing scaffold uses a monorepo for applications, shared packages, services and connectors.
- Decision: Preserve a pnpm/uv monorepo with initialized applications and shared packages. Keep future services and connectors documented as boundaries only.
- Alternatives: Separate repositories; single application package.
- Consequences: Shared contracts are discoverable and dependency operations are centralized. Repository boundaries must prevent speculative package growth.
- Constraints: Add packages only when they have a current consumer.
