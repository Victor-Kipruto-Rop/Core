# ADR-008: Security and Multi-tenancy

- Status: Accepted Phase 01 controls; proposed future controls
- Context: A multi-tenant platform requires isolation and identity controls.
- Decision: Implement environment secret validation, CORS, security headers, network isolation and non-root containers now. Authentication, RBAC and tenant isolation remain future work.
- Alternatives: Public default credentials; host network access.
- Consequences: Phase 01 establishes safe local and production startup boundaries.
- Constraints: Until PostgreSQL RLS or an equivalent database-enforced boundary is deployed, every workspace-scoped route must pass the centralized FastAPI workspace context and repository/resource queries must include the workspace ID. Membership and API-key authorization changes must be covered by regression tests.
