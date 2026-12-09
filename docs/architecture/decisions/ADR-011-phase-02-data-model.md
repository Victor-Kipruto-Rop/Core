# ADR-011: Phase 02 Relational Data Model

- Status: Accepted
- Context: Phase 02 requires authoritative PostgreSQL metadata for workspaces, connectors, sources, pipelines, datasets and audit records.
- Decision: Use SQLAlchemy 2 async models and Alembic migrations. Enforce workspace foreign keys and repository-level workspace filters. Store credential values only as external secret references.
- Alternatives: JSON documents; unrestricted ORM repositories.
- Consequences: Metadata integrity is database-enforced while future integrations retain clear model boundaries.
- Constraints: Authentication and complete tenant authorization remain for Phase 03.
