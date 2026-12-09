# ADR-029: Resumable owner workspace provisioning

- Status: Accepted
- Context: Newly created workspaces need a server-verified path from owner
  membership creation to a usable dashboard. The existing member welcome flow
  must remain distinct and invitation onboarding must not be expanded.
- Decision:
  - Give owners a resumable setup wizard for default source synchronization
    preferences, optional team invitations, optional source connection, and a
    readiness review. Keep invited-member onboarding unchanged.
  - Store typed wizard state under the reserved
    `workspace.settings.workspace_setup` key. Initialize it in the same
    transaction as workspace and owner membership creation, preserve it when
    workspace settings are edited, and avoid a schema migration.
  - Allow only an owner to update setup state. Treat dashboard routing as
    usability only; workspace permissions and all readiness checks remain
    server-authoritative.
  - Persist an explicit skip for optional team and source steps. A source must
    be saved before it can be tested because the connector test endpoint
    operates on persisted sources. Save it as pending, then mark it connected
    only after the API records a successful connection test.
  - Validate active workspace profile, owner membership, saved preferences,
    a team decision, and either a verified source or an explicit source skip
    on the server before persisting onboarding completion.
  - Apply the saved sync preference when creating sources. Connector
    capabilities remain authoritative and determine whether that preference
    can be selected.
- Alternatives: Keep all setup state in browser storage; make optional steps
  appear complete by default; mark a source connected when it is merely saved;
  merge owner provisioning into invitation-member onboarding; add a new
  workspace setup table and migration.
- Consequences: Owners can resume after navigation or a failed source test,
  while the API prevents premature completion. Setup remains colocated with
  workspace settings, so settings updates must preserve the reserved key.
  External provider authorization, mail delivery, and production acceptance
  remain separately gated.
- References:
  - [ADR-028: Workspace entry, invitations, and membership onboarding](ADR-028-workspace-entry-invitations-and-onboarding.md)
  - [Owner provisioning flow](../../../flowcharts/24-phase04-workspace-provisioning.md)
