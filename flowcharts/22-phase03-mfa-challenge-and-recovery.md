# Phase 03 MFA challenge and recovery

```mermaid
flowchart TD
    Authenticated[Primary authentication successful] --> Method{Verification method}
    Method -->|Authenticator code| TOTP[Enter or paste authenticator code]
    TOTP --> TOTPValid{TOTP valid?}
    TOTPValid -->|No| TOTPError[Show associated error; retry within Keycloak limits]
    TOTPError --> TOTP
    TOTPValid -->|Yes| Verified[Second factor verified]
    Method -->|Recovery code| Recovery[Enter saved recovery code]
    Recovery --> RecoveryValid{Valid and unused?}
    RecoveryValid -->|No| RecoveryError[Show associated error; retry within Keycloak limits]
    RecoveryError --> Recovery
    RecoveryValid -->|Yes| Consume[Consume one-time recovery code]
    Consume --> Verified
    Method -->|Authenticator unavailable| Support[Start secure account-recovery request]
    Support --> Identity{Identity independently verified and recovery approved?}
    Identity -->|No| Deny[Do not change credentials; use verified support process]
    Identity -->|Yes| Operator[Authorized operator runs audited Keycloak recovery]
    Operator --> Revoke[Revoke sessions and old TOTP/recovery credentials]
    Revoke --> Require[Require TOTP and recovery-code re-enrollment]
    Require --> ReEnroll[User signs in and completes Keycloak required actions]
    ReEnroll --> Verified
    Verified --> OIDC[Complete OIDC authentication]
    OIDC --> Session[Establish secure dashboard session]
    Session --> Authorization[Authorize workspace access]
    Authorization --> Dashboard[Core Dashboard]
```

TOTP and supported one-time recovery codes remain Keycloak-owned alternatives
in the existing conditional MFA browser flow. The login theme supports pasting
an entire authenticator code, announces invalid-code errors through an
associated field description, and returns to the same challenge after
Keycloak rejects an invalid or consumed recovery code. Keycloak's configured
brute-force controls remain authoritative for retry limits.

Losing an authenticator is not a self-service MFA bypass. Users should use a
saved, unused recovery code first. If they have lost access to both factors,
an operator must complete independent identity verification and approve a
support case before running
[`recover_lost_mfa.py`](../infrastructure/keycloak/recover_lost_mfa.py).
That guarded Keycloak Admin API operation requires an exact username, verified
email, operator credentials, an approved case reference, and explicit
confirmation flags. It revokes sessions, removes only TOTP/recovery-code
credentials, clears brute-force state, and requires both MFA enrollment
actions. Password and other credentials are preserved. Keycloak admin events
record the account mutation with event details disabled; the command emits a
structured recovery record without authenticator or recovery secrets.

The local Chromium acceptance exercises valid/invalid authenticator codes,
invalid and consumed recovery codes, lost-factor recovery, audit-event checks,
MFA re-enrollment, and successful sign-in with both replacement factors.
