# ADR-029: Resumable owner workspace provisioning

- Status: Accepted
- Context: Newly verified users need a resumable first-run flow before entering
  the dashboard. Workspace-owner setup and invitation-member onboarding have
  different requirements and must remain distinct.
- Decision:
  - Route verified users with no workspace to a standalone `/onboarding`
    entry. Capture individual/organization type and organization profile at
    workspace creation, then route the owner to `/onboarding/{workspaceSlug}`.
    Keep the setup UI outside the dashboard shell. Existing source, storage,
    and pipeline forms are reused on `/onboarding/{workspaceSlug}/data-sources`,
    `/onboarding/{workspaceSlug}/storage`, and
    `/onboarding/{workspaceSlug}/pipelines`, each in a minimal onboarding-only
    shell.
  - Give owners a resumable sequence for workspace profile, source sync
    preferences, explicit team invite/skip decision, first project,
    infrastructure provider choice, source connection, destination, pipeline,
    review, a completion confirmation, and dashboard entry. Source,
    destination, and pipeline can be skipped where the product allows.
    Invited-member onboarding remains distinct.
  - Store typed wizard state under the reserved
    `workspace.settings.workspace_setup` key. Initialize it in the same
    transaction as workspace and owner membership creation, preserve it when
    workspace settings are edited. Persist destination/pipeline skip state and
    the infrastructure choice under `workspace.settings.onboarding`.
  - Persist projects as workspace-scoped records with owner-only creation,
    workspace-authorized listing, audit events, and a unique project name per
    workspace. A project table and migration are required.
  - Allow only an owner to update setup state. Treat dashboard routing as
    usability only; workspace permissions and all readiness checks remain
    server-authoritative.
  - Persist an explicit skip for optional team and source steps. A source must
    be saved before it can be tested because the connector test endpoint
    operates on persisted sources. Save it as pending, then mark it connected
    only after the API records a successful connection test.
  - Validate the active workspace and organization profile, owner membership,
    saved preferences, a team decision, a first project, a supported
    infrastructure choice, and either a verified source or explicit source
    skip on the server before persisting completion. Destination and pipeline
    may be explicitly skipped and are not readiness requirements.
  - Apply the saved sync preference when creating sources. Connector
    capabilities remain authoritative and determine whether that preference
    can be selected.
- Alternatives: Keep all setup state in browser storage; make optional steps
  appear complete by default; mark a source connected when it is merely saved;
  merge owner provisioning into invitation-member onboarding; wrap setup
  routes in the full dashboard shell; treat an infrastructure choice as
  provider provisioning.
- Consequences: Owners can resume after navigation or a failed source test,
  while the API prevents premature completion. Setup remains colocated with
  workspace settings, so settings updates must preserve reserved setup state.
  The provider choice records a preferred destination provider; it does not
  provision external infrastructure. External provider authorization, mail
  delivery, and production acceptance remain separately gated.
- References:
  - [ADR-028: Workspace entry, invitations, and membership onboarding](ADR-028-workspace-entry-invitations-and-onboarding.md)
  - [Owner provisioning flow](../../../flowcharts/24-phase04-workspace-provisioning.md)
