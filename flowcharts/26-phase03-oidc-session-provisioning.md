# Phase 03 OIDC session and identity provisioning

```mermaid
sequenceDiagram
  actor User
  participant Browser
  participant Next as Core Next.js
  participant Redis
  participant Keycloak
  participant API as FastAPI
  participant DB as PostgreSQL

  User->>Browser: Start sign-in or registration
  Browser->>Next: GET /api/auth/login or /api/auth/register
  Next->>Next: Generate state, nonce, and PKCE verifier
  Next->>Redis: SET transaction by state, NX, TTL 10 minutes
  Redis-->>Next: Transaction stored
  Next-->>Browser: Redirect with state, nonce, and S256 challenge
  Browser->>Keycloak: Authorization request
  Keycloak->>Keycloak: Authenticate account and complete required actions/MFA
  Keycloak-->>Browser: Redirect with authorization code and state
  Browser->>Next: GET /api/auth/callback
  Next->>Redis: GETDEL transaction by state
  Redis-->>Next: Verifier, nonce, and safe return path
  Next->>Keycloak: Exchange code with PKCE verifier
  Keycloak-->>Next: Access, refresh, and ID tokens
  Next->>Next: Verify ID-token signature, issuer, audience, expiry, nonce, and email status
  Next->>API: POST /api/v1/auth/provision with bearer access token
  API->>API: Validate access token and maximum lifetime
  API->>Redis: Check subject logout cutoff
  Redis-->>API: Token is still active
  API->>DB: Synchronize identity and resolve active memberships, roles, and permissions
  DB-->>API: User and authorized workspace contexts
  API-->>Next: User profile and workspace permission context
  Next->>Redis: Store access/refresh tokens under hashed opaque session ID, TTL 30 minutes
  Redis-->>Next: Session stored
  Next-->>Browser: Set HttpOnly session cookie, then redirect to safe return path

  opt Protected dashboard API request
    Browser->>Next: Request with opaque session cookie
    Next->>Redis: Load server-side token session
    Redis-->>Next: Access and refresh tokens
    Next->>API: Forward bearer access token
    opt Access token expired
      Next->>Keycloak: Refresh access token
      Keycloak-->>Next: Rotated token pair
      Next->>Redis: Update server-side session
    end
    API-->>Next: Authorized response
    Next-->>Browser: Response
  end

  opt Direct API logout with bearer token
    Browser->>API: POST /api/v1/auth/logout
    API->>API: Require a user identity and validate issuer
    API->>Redis: Record subject token cutoff with bounded TTL
    API->>Keycloak: Service-client user logout for all provider sessions
    Keycloak-->>API: Revocation result
    API-->>Browser: Success only after provider confirms revocation
  end

  Note over Browser,Redis: Browser receives only a random HttpOnly session ID, never OIDC tokens or PKCE secrets.
  Note over Next,Redis: Redis failures fail closed, and no dashboard session is issued without transaction consumption, identity provisioning, and session persistence.
```
