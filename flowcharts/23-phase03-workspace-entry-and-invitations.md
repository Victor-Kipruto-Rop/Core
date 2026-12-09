# Workspace entry, onboarding, and invitations

```mermaid
flowchart TD
    Authenticated[Authenticated Core user] --> Load[Load active memberships and matching pending invitations]
    Load --> Pending{Pending invitation?}
    Pending -->|Yes| Review[Review invitation details]
    Review --> Accept[Accept invitation]
    Accept --> Validate{Verified email matches and invitation is active?}
    Validate -->|No| InviteError[Display invitation error and refresh invitations]
    InviteError --> Load
    Validate -->|Yes| Membership[Create or reactivate authorized membership; audit acceptance]
    Membership --> Refresh[Refresh active memberships]
    Pending -->|No| Count{Active workspace count}
    Refresh --> Count
    Count -->|Zero| Welcome[Welcome to Core]
    Welcome --> Action{Choose action}
    Action --> Create[Create workspace]
    Create --> Owner[Create workspace and owner membership]
    Owner --> Onboarding[Workspace onboarding]
    Onboarding --> Select[Select available workspace]
    Count -->|One| Context[Load workspace context]
    Count -->|Multiple| Picker[Workspace selection page]
    Picker --> Select
    Select --> Context
    Context --> Active{Workspace active and membership authorized?}
    Active -->|No| Unavailable[Workspace unavailable]
    Active -->|Yes| Resolve[Resolve role and permissions]
    Resolve --> Complete{Membership onboarding complete?}
    Complete -->|No| Onboarding
    Complete -->|Yes| Dashboard[Core Dashboard]
```

Pending invitations are listed only for a synchronized, active user whose
email is verified. Accepting a listed invitation uses its identifier, but the
API rechecks identity, invitation expiry/status, workspace availability, and
role scope before creating or reactivating membership. Raw invitation tokens
are not exposed by the pending-invitation API. The existing email-link flow
continues to preview and accept token-based invitations.

Onboarding completion is stored on the individual workspace membership and
written once with an audit event. Existing memberships are backfilled as
complete; newly created workspace-owner and invited memberships begin
incomplete. Workspace membership and permissions remain server-authoritative.
