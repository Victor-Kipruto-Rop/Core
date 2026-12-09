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
  Form -->|too many failures| Restriction[Temporary brute-force restriction]
  Restriction -->|wait and retry| Form
  Password --> Enabled{Account enabled?}
  Enabled -->|no| Disabled[Account unavailable]
  Disabled --> Recovery
  Enabled -->|yes| Required{Required actions pending?}
  Required -->|yes| Actions[Verification or MFA required actions]
  Actions --> Required
  Required -->|no| MFA{Configured second factor?}
  MFA -->|none| Callback
  MFA -->|OTP| OTP[Authenticator code]
  MFA -->|recovery| Codes[Single-use recovery code]
  OTP --> Callback
  Codes --> Callback
  Form --> Broker[Enabled Google or GitHub broker - external callback pending]
  Broker --> Callback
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
  Cookie --> API[Next.js BFF to FastAPI protected APIs]
```
