# Phase 04 dashboard request flow

```mermaid
flowchart TD
  Browser[Browser] --> Entry[Dashboard entry and workspace selection]
  Entry -->|GET auth/me| BFF[Same-origin API proxy]
  BFF --> PathCheck{Allowed API path?}
  PathCheck -->|No| Reject[Reject request]
  PathCheck -->|Yes| Cookie{Access cookie present?}
  Cookie -->|No| SignIn[Show signed-out state]
  Cookie -->|Yes| Forward[Forward token and correlation ID]
  SignIn --> Login[OIDC authorization-code PKCE]
  Login --> Callback[Validate state and exchange code server-side]
  Callback --> CookieSet[Set HttpOnly session cookies]
  CookieSet --> Entry
  Forward --> API[FastAPI]
  API --> Membership{Active workspace membership?}
  Membership -->|No| Deny[Return authorization error]
  Membership -->|Yes| Permission{Required permission granted?}
  Permission -->|No| Deny
  Permission -->|Yes| Resource[Read or update workspace resource]
  Resource --> Response[Return no-store API response]
  Response --> BFF
  Deny --> BFF
  BFF --> Browser
```

The browser never reads the access token. UI permission checks shape navigation
and feedback; FastAPI independently enforces membership and permissions.
