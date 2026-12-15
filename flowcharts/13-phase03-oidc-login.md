# Phase 03 OIDC login

```mermaid
flowchart LR
  Browser --> Login[Next.js login route]
  Login --> PKCE[Generate state and PKCE]
  PKCE --> Keycloak[Keycloak authorization endpoint]
  Keycloak --> Form[Core Keycloak login theme]
  Form -->|expired or restart unavailable| Recovery[Core auth recovery page]
  Recovery --> Login
  Form --> Password[Keycloak password]
  Password --> Enabled{Account enabled?}
  Enabled -->|no| Disabled[Account unavailable]
  Disabled --> Recovery
  Enabled -->|yes| Required{Required actions pending?}
  Required -->|yes| Actions[Verification or MFA required actions]
  Actions --> Required
  Required -->|no| MFA{Configured second factor?}
  MFA -->|none| LoginEvent
  MFA -->|OTP| OTP[Authenticator code]
  MFA -->|recovery| Codes[Single-use recovery code]
  OTP --> LoginEvent
  Codes --> LoginEvent
  Broker --> LoginEvent
  LoginEvent[Persist authentication audit event] --> NewNetwork{Source IP changed?}
  NewNetwork -->|yes| SecurityEmail[Send security notification email]
  NewNetwork -->|no| Callback
  SecurityEmail --> Callback
  Form -->|too many failures| Restriction[Temporary brute-force restriction]
  Restriction -->|wait and retry| Form
  Form --> Broker[Enabled Google or GitHub broker - external callback pending]
  Callback[Next.js callback]
  Callback -->|single-use Redis transaction| State[Validate state and nonce]
  State -->|expired or unavailable| Recovery
  Callback --> Token[Exchange authorization code]
  Token --> Claims[Validate signature, issuer, audience, expiry and nonce]
  Claims --> Provision[FastAPI identity and workspace provisioning]
  Provision --> DB[(PostgreSQL user, membership and permission context)]
  Provision -->|provisioning failure| Recovery
  Provision --> Session[Create Redis-backed server session]
  Session --> Cookie[Opaque HttpOnly Secure session cookie]
  Cookie --> RouteGuard[Server-side workspace route guard]
  RouteGuard -->|valid Redis session| WorkspacePage[Render workspace page]
  RouteGuard -->|missing or revoked session| Recovery
  WorkspacePage --> API[Next.js BFF to FastAPI protected APIs]
  Cookie --> API
  API --> Settings[Account settings]
  Settings --> SessionList[View active sessions]
  SessionList --> RevokeOne[Revoke selected session]
  SessionList --> RevokeAll[Revoke all Core sessions]
  RevokeOne -->|current session| ProviderLogout
  RevokeAll --> ProviderLogout
  Settings --> Delete[Confirm account deletion]
  Delete --> Ownership{Owns an active workspace?}
  Ownership -->|yes| Transfer[Transfer workspace ownership first]
  Transfer --> Settings
  Ownership -->|no| Configured{Deletion service configured?}
  Configured -->|no| Unavailable[Return unavailable; leave account unchanged]
  Configured -->|yes| Anonymize[Anonymize profile, remove memberships, write workspace audit]
  Anonymize -->|commit deletion job| Job[(Durable identity deletion job)]
  Anonymize -->|deny protected API access| ApiDenied[Protected API access denied]
  Job --> Revoke[Revoke all Core dashboard sessions]
  Revoke --> ProviderLogout[Sign out from Keycloak]
  Job --> Worker[Periodic deletion worker]
  Worker --> DeleteIdentity[Delete Keycloak identity with service account]
  DeleteIdentity -->|success or already absent| Complete[Mark job completed]
  DeleteIdentity -->|provider failure| Retry[Retry with bounded backoff]
  Retry --> Worker
```
