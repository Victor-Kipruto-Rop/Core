# ADR-046: Workspace and organization management

- Status: Accepted
- Decision:
  - Keep individual and organization workspaces in the same workspace tenant
    boundary. Organization workspaces have a validated organization profile;
    no separate organization-wide resource namespace is introduced.
  - Enforce configured member limits against active members plus unexpired
    invitations. Keep monthly embedding token and budget limits on the existing
    reservation path and report actual usage through the workspace API.
  - Allow a verified invitee to reject their pending invitation. Audit
    acceptance and rejection.
  - Restrict ownership transfer, workspace suspension/reactivation, limits,
    and deletion to the current owner. Transfer promotes the new owner and
    retains the former owner as an administrator.
  - Suspend access through the centralized workspace context. Keep an
    owner-only lifecycle context for reactivation and deletion. Delete by
    soft-deleting and archiving the workspace so audit history and retained
    data are not removed implicitly.
- Consequences: Existing workspace-scoped resource checks remain authoritative.
  A workspace deletion is an access revocation and retention state, not a
  physical cascade; retention and permanent erasure remain separate operations.
