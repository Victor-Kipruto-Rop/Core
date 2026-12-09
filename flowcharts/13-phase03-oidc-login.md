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
  Password --> MFA{Configured second factor?}
  MFA -->|none| Callback
  MFA -->|OTP| OTP[Authenticator code]
  MFA -->|recovery| Codes[Single-use recovery code]
  OTP --> Callback
  Codes --> Callback
  Form --> Broker[Enabled Google or GitHub broker - external callback pending]
  Broker --> Callback
  Callback[Next.js callback]
  Callback --> Token[Exchange authorization code]
  Callback -->|state-keyed transaction cookie| State[Validate state and nonce]
  State -->|expired or unavailable| Recovery
  Token --> Session[HTTP-only secure session cookies]
  Session --> API[FastAPI protected APIs]
```
