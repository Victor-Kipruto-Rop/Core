# Phase 03 MFA enrollment

```mermaid
flowchart TD
    Authenticated[Identity authenticated] --> Required{MFA enrollment required?}
    Required -->|No| Continue[Continue authentication]
    Required -->|Yes| RequiredAction[Keycloak CONFIGURE_TOTP required action]
    RequiredAction --> Configure[Configure authenticator]
    Configure --> Secret[Generate TOTP secret]
    Secret --> Setup[Display QR code or manual setup key]
    Setup --> App[User configures authenticator app]
    App --> Code[Enter verification code]
    Code --> Valid{Code valid?}
    Valid -->|No| Error[Show inline, field-associated error]
    Error --> Code
    Valid -->|Yes| Activate[Activate TOTP credential]
    Activate --> Audit[Record UPDATE_TOTP event]
    Audit --> Recovery{Recovery codes supported?}
    Recovery -->|No| Complete[Complete authentication]
    Recovery -->|Yes| Generate[Generate recovery codes]
    Generate --> Display[Display recovery codes securely]
    Display --> Acknowledged{Recovery instructions acknowledged?}
    Acknowledged -->|No| KeepVisible[Keep codes visible; require acknowledgement]
    KeepVisible --> Acknowledged
    Acknowledged -->|Yes| Save[Save one-time recovery codes]
    Save --> Complete
    Continue --> Complete
    Complete --> Workspace[Workspace authorization]
    Workspace --> Dashboard[Core Dashboard]
```

MFA enrollment is conditional per user. Keycloak's `CONFIGURE_TOTP` required
action selects the enrollment path; users without it continue through the
existing conditional browser flow. Provisioning assigns both
`CONFIGURE_TOTP` and `CONFIGURE_RECOVERY_AUTHN_CODES` when policy requires the
complete enrollment path. The recovery-code action is enabled for supported
Keycloak versions and its setup form requires an explicit acknowledgement
before saving codes.

The realm records successful TOTP enrollment as `UPDATE_TOTP` in Keycloak's
event store. The MFA configuration script enables this event idempotently; the
acceptance test verifies that event and confirms it does not contain TOTP or
recovery-code secrets. Invalid setup codes stay on the form with an associated
field error and can be retried.

The local Chromium acceptance passed 1/1 against Keycloak and the Compose
dashboard. It exercises both the no-enrollment and required-enrollment paths,
TOTP enrollment, recovery-code acknowledgement and sign-in, and user cleanup.
