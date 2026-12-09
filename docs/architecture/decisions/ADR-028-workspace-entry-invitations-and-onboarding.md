# ADR-028: Workspace Entry, Invitations, and Membership Onboarding

- Status: Accepted
- Context: The authenticated dashboard must resolve a user's active workspace
  memberships, surface invitations addressed to that user, and provide a
  repeatable first-entry experience without trusting client navigation state.
- Decision:
  - List pending invitations only after resolving an active, email-verified
    application user. Return invitation context, never the raw email-link token.
  - Permit acceptance by invitation ID only when the authenticated user's
    verified email matches the invitation. Recheck status, expiration,
    workspace availability, role scope, and membership state in the API.
  - Keep token-based invitation preview and acceptance for recipients arriving
    from email links.
  - Restrict granting the owner role, by invitation or membership update, to
    an existing workspace owner. An administrator may assign roles only within
    the administrator's existing permission boundary.
  - Store onboarding completion per workspace membership. Backfill existing
    memberships as complete so the migration preserves existing entry
    behavior. New owner and invitation memberships start incomplete; completion
    is idempotent and audited.
  - Use the dashboard onboarding gate for routing and usability only. API
    workspace membership and permission checks remain the security boundary.
- Alternatives: Expose invitation tokens in a user-facing list; allow
  administrators to grant owner-only transfer/delete permissions; store
  workspace-wide onboarding state; add an unverified client-only onboarding
  flag; route all existing members through a new onboarding flow.
- Consequences: Users can accept invitations from the authenticated dashboard
  even when they no longer have the original email link. Membership creation
  remains protected by verified identity and workspace authorization. The
  migration leaves existing users' routing unchanged.
- References: [ADR-015](ADR-015-dashboard-bff-and-workspace-scope.md),
  [workspace entry flow](../../../flowcharts/23-phase03-workspace-entry-and-invitations.md),
  [email-link acceptance flow](../../../flowcharts/25-phase03-invitation-acceptance.md).
