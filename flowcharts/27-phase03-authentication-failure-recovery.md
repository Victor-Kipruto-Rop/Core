# Phase 03: Authentication failure recovery

```mermaid
flowchart TD
  Start[Authentication failure] --> Classify{Classify failure}

  Classify --> Credentials[Invalid credentials]
  Classify --> Verification[Expired verification link]
  Classify --> PasswordReset[Expired password reset link]
  Classify --> ExpiredTransaction[Expired authentication transaction]
  Classify --> InvalidState[Invalid callback state]
  Classify --> LostCookie[Missing Keycloak restart cookie]
  Classify --> Mfa[Invalid MFA code]
  Classify --> Restricted[Account restricted]
  Classify --> ProviderDown[Identity provider unavailable]

  Credentials --> RetryCredentials[Retry sign-in]
  Verification --> ResendVerification[Request verification email]
  PasswordReset --> RetryPasswordReset[Request password reset]
  ExpiredTransaction --> FreshOidc[Start fresh OIDC transaction]
  InvalidState --> FreshOidc
  LostCookie --> FreshOidc
  Mfa --> RetryMfa[Retry MFA or use recovery code]
  Restricted --> Support[Contact authorized support]
  ProviderDown --> RetryProvider[Service unavailable; retry later]

  RetryCredentials --> Continue[Authentication continues]
  ResendVerification --> Continue
  RetryPasswordReset --> Continue
  FreshOidc --> Continue
  RetryMfa --> Continue
  RetryProvider --> Continue
  Support --> End[End]

  Continue --> Authenticated{Authentication successful?}
  Authenticated -->|Yes| Authorize[Workspace authorization]
  Authenticated -->|No| Classify
  Authorize --> Dashboard[Core Dashboard]
```

Recovery is handled by the system that owns the failure: Keycloak retains
credential, email, password-reset, and MFA challenges, while the dashboard
callback classifies OIDC state, provider, and provisioning failures. Fresh
dashboard sign-in creates a new OIDC transaction; invalid or missing state
never establishes a session. Verification-email resend remains within
Keycloak's email-verification flow and does not expose a public account lookup
or resend endpoint.

An expired admin-issued action link can have no client context. The Core theme
uses the configured dashboard URL in that case, and the Keycloak dashboard
client's base URL must match the running dashboard. Disposable local browser
acceptance covers expired verification and password actions, a fresh link in a
second tab, lost restart cookies, and return to authenticated dashboard entry.
