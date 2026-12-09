# Phase 03 password recovery

```mermaid
flowchart TD
  Login[Keycloak sign-in] --> Forgot[Forgot password]
  Forgot --> Identifier[Enter email or username]
  Identifier --> Submit[Submit recovery request]
  Submit --> Throttle{Within recovery limits?}
  Throttle -->|no| Generic[Display generic confirmation]
  Throttle -->|yes| Eligible{Enabled account with recovery email?}
  Eligible -->|no| Generic
  Eligible -->|yes| Email[Send signed reset link]
  Email -->|delivery failure| Generic
  Email -->|sent| SentConfirmation[Display the same generic confirmation]
  Generic --> SignIn[Return to sign-in]
  SentConfirmation --> Open[Open recovery link]
  Open --> Token{Valid, unexpired, unused token?}
  Token -->|no| Invalid[Show recovery error and request-new-link action]
  Invalid --> Forgot
  Token -->|yes| NewPassword[Enter and confirm new password]
  NewPassword --> Policy{Password policy satisfied?}
  Policy -->|no| Validation[Show accessible validation feedback]
  Validation --> NewPassword
  Policy -->|yes| Update[Update password]
  Update --> Consume[Consume single-use recovery token]
  Consume --> Revoke[Revoke online and offline user sessions]
  Revoke --> Audit[Persist password-reset security event]
  Audit --> Success[Password successfully reset]
  Success --> LoginAgain[Return to sign-in]
  LoginAgain --> Authenticate[Authenticate with new password]
  Authenticate --> MFA{MFA required?}
  MFA -->|yes| Challenge[Complete configured MFA]
  MFA -->|no| Dashboard[Core Dashboard]
  Challenge --> Dashboard
```

Recovery is handled by Keycloak, not by the dashboard or API. Reset requests
are rate-limited to three per account and twenty per source address per
15-minute bucket. Unknown, disabled, throttled, and mail-failure paths return
the same generic confirmation and do not send a link. Keycloak issues
15-minute signed, single-use reset tokens and enforces the realm password
policy (12 characters, including uppercase, lowercase, and a digit).

On `UPDATE_PASSWORD`, the Keycloak event listener revokes all online and
offline sessions for the user. The realm event store retains reset-request,
reset-token, and password-update events for seven days. The reset email
provider is configured locally to use Mailpit; production SMTP and sender
domain authentication remain external deployment requirements.

The flow is exercised by
[`keycloak-password-recovery.spec.ts`](../apps/dashboard/tests/e2e/keycloak-password-recovery.spec.ts),
which provisions and deletes a disposable account, verifies generic
confirmation and throttling, validates a reset and token replay, checks session
revocation and the audit event, asserts the token's 900-second lifetime, and
signs in with the new password. The focused Chromium acceptance passed 1/1
against local Keycloak, Mailpit, and the Compose dashboard.
