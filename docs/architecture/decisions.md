# Architecture decisions

- Preserve raw data before validation.
- Enforce tenant permissions before retrieval.
- Use SQL for exact numerical analysis.
- Advance checkpoints only after durable persistence and durable retry registration where required.
- Treat retrieved documents as untrusted input.
- Cloud provider and deployment scale remain undecided.
- The dashboard uses a same-origin backend-for-frontend proxy; workspace permissions are enforced by the API.
- [ADR-015: Dashboard BFF and workspace authorization](decisions/ADR-015-dashboard-bff-and-workspace-scope.md)
- [ADR-016: Dashboard theme and feedback](decisions/ADR-016-dashboard-theme-and-feedback.md)
- [ADR-017: Workspace query lifecycle](decisions/ADR-017-workspace-query-lifecycle.md)
- [ADR-046: Workspace and organization management](decisions/ADR-046-workspace-and-organization-management.md)
- [ADR-047: Project environments and access](decisions/ADR-047-project-environments-and-access.md)
- [ADR-021: Legal publication gate](decisions/ADR-021-legal-publication-gate.md)
- [ADR-023: Phase 07 processing and quality](decisions/ADR-023-phase-07-processing-and-quality.md)
- [ADR-023: Phase 08 raw storage seam](decisions/ADR-023-phase-08-raw-storage-seam.md)
- [ADR-024: Phase 08 universal storage and publication](decisions/ADR-024-phase-08-universal-storage.md)
