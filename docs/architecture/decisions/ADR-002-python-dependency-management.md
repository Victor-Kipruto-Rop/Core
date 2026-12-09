# ADR-002: Python Dependency Management

- Status: Accepted for Phase 01
- Context: Python applications require reproducible dependencies and package imports.
- Decision: Use uv workspace members for the API and shared Python packages; use `uv.lock` and editable workspace sources.
- Alternatives: Requirements files; independent virtual environments.
- Consequences: One locked environment supports all initialized Python packages.
- Constraints: Do not add future services as workspace members until they contain implementation.
