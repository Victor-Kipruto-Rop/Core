# Workspace invitation acceptance

```mermaid
flowchart TD
    Admin[Authorized administrator sends invitation] --> ValidateSend{Can invite this role and address?}
    ValidateSend -->|No| SendDenied[Return validation or permission error]
    ValidateSend -->|Yes| Token[Generate cryptographically secure token]
    Token --> Store[Store token hash with seven-day expiry]
    Store --> Email[Send invitation email]
    Email --> Delivery{Email delivered?}
    Delivery -->|No| Retry[Report delivery failure and allow resend]
    Delivery -->|Yes| Open[Recipient opens invitation link]
    Retry --> Token
    Open --> Preview[Preview invitation using token hash]
    Preview --> State{Invitation status?}
    State -->|Pending and unexpired| Authenticated{User authenticated?}
    State -->|Accepted| Already[Show already accepted; continue through standard sign-in]
    State -->|Invalid, expired or revoked| Invalid[Show safe recovery guidance]
    Authenticated -->|No| Account{Existing account?}
    Account -->|Yes| SignIn[Sign in with invited email]
    Account -->|No| Register[Register and verify invited email]
    SignIn --> CompleteAuth[Complete authentication]
    Register --> CompleteAuth
    Authenticated -->|Yes| Identity[Resolve active identity]
    CompleteAuth --> Identity
    Identity --> Verified{Identity active and email verified?}
    Verified -->|No| Verify[Verify invited email or deny acceptance]
    Verify --> CompleteAuth
    Verified -->|Yes| Match{Verified email matches invitation?}
    Match -->|No| Switch[Switch account or deny acceptance]
    Match -->|Yes| Review[Review workspace and assigned role]
    Review --> Accept[Recipient accepts invitation]
    Accept --> Lock[Lock invitation and revalidate token, identity, workspace and role]
    Lock --> Ready{All checks pass?}
    Ready -->|No| Reject[Reject acceptance without changing membership]
    Ready -->|Yes| Transaction[Create or reactivate membership transactionally]
    Transaction --> Consume[Consume invitation token]
    Consume --> Audit[Record invitation acceptance audit event]
    Audit --> Commit[Commit membership, token and audit together]
    Commit --> Permissions[Resolve workspace membership and permissions]
    Permissions --> Onboard{Membership onboarding complete?}
    Onboard -->|No| Onboarding[Complete required workspace onboarding]
    Onboard -->|Yes| Dashboard[Open Core Dashboard]
    Onboarding --> Dashboard
```

See [Mermaid source](25-phase03-invitation-acceptance.mmd). Workspace
invitations use a one-time cryptographic token whose hash is stored by the API.
The recipient can inspect safe workspace and role details before signing in or
registering. Acceptance requires an active verified identity matching the
invited email. Membership activation, invitation consumption, and the audit
record are committed together; workspace permissions are resolved by the API.
Memberships with incomplete onboarding continue through the existing
onboarding gate before the dashboard.
