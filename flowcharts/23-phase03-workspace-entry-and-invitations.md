# Workspace entry, onboarding, and invitations

```mermaid
flowchart TD
    Authenticated[Authenticated Core user] --> Load[Load active memberships and matching pending invitations]
    Load --> Pending{Pending invitation?}
    Pending -->|Yes| Review[Review invitation details]
    Review --> Decision{Accept invitation?}
    Decision -->|Yes| Accept[Accept invitation]
    Decision -->|No| Reject[Reject invitation; verify recipient and audit rejection]
    Reject --> Refresh
    Accept --> Validate{Verified email matches and invitation is active?}
    Validate -->|No| InviteError[Display invitation error and refresh invitations]
    InviteError --> Load
    Validate -->|Yes| Membership[Create or reactivate authorized membership; audit acceptance]
    Membership --> Refresh[Refresh active memberships]
    Pending -->|No| Count{Active workspace count}
    Refresh --> Count

    Count -->|Zero| Welcome[Open standalone /onboarding]
    Welcome --> Action{Choose individual or organization}
    Action --> Create[Configure workspace name and profile]
    Create --> Owner[Create workspace and owner membership]
    Owner --> Onboarding[Redirect to /onboarding/{workspaceSlug}]
    Count -->|One| Context[Load workspace context]
    Count -->|Multiple| Picker[Standalone workspace picker]
    Picker --> Select[Select a workspace]
    Select --> Context

    Context --> Active{Workspace active and membership authorized?}
    Active -->|No| Unavailable[Workspace unavailable]
    Active -->|Yes| Resolve[Resolve role and permissions]
    Resolve --> Complete{Membership onboarding complete?}
    Complete -->|No| Resume[Resume standalone workspace onboarding]
    Resume --> Onboarding
    Complete -->|Yes| Dashboard[Core Dashboard]
```

Pending invitations are listed only for a synchronized, active user whose
email is verified. Accepting a listed invitation uses its identifier, but the
API rechecks identity, invitation expiry/status, workspace availability, and
role scope before creating or reactivating membership. Raw invitation tokens
are not exposed by the pending-invitation API. The existing email-link flow
continues to preview and accept token-based invitations. A verified recipient
can also reject a pending invitation; rejection is audited and removes it from
the pending list.

The standalone onboarding entry is used after verified-account sign-in when
there is no workspace. Workspace creation stores individual/organization type
and organization profile before opening resumable owner setup. A selected
workspace with incomplete membership onboarding resumes at
`/onboarding/{workspaceSlug}`; the legacy dashboard onboarding route redirects
there. Completion is stored on the individual workspace membership and
audited once. Workspace membership and permissions remain server-authoritative.
