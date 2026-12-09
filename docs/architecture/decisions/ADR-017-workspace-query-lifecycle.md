# ADR-017: Workspace Query Lifecycle

- Status: Accepted for Phase 04
- Context: The dashboard can switch between workspaces while workspace-scoped queries are in flight or cached. Reusing an unscoped key risks displaying one tenant's data in another tenant's view.
- Decision: Include workspace identity in tenant-scoped query keys. Cancel and remove workspace queries before switching routes, and clear sensitive query state when the authenticated session expires. The API remains the authorization authority.
- Alternatives: Keep one shared cache; rely only on component unmounting; use a full page reload for every workspace transition.
- Consequences: Workspace transitions have an explicit cache lifecycle and may refetch data after switching back. Client-side cache isolation reduces accidental stale-data flashes but does not replace server-side authorization.
- Constraints: Never treat client cache keys, selected workspace state or hidden navigation as proof of authorization.
