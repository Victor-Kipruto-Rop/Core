# ADR-013: Keycloak OIDC Identity Provider

- Status: Accepted
- Context: Phase 03 requires authentication, verification and account recovery without duplicating password storage.
- Decision: Use a dedicated Keycloak realm and PostgreSQL database, Authorization Code Flow with PKCE for browsers, and centralized FastAPI JWT validation.
- Alternatives: Custom password authentication; frontend-only identity checks.
- Consequences: Identity lifecycle is owned by Keycloak while application authorization remains in FastAPI and PostgreSQL.
- MFA follow-up (2026-12-08): Pin local Keycloak to 26.3.5, where recovery
  authentication codes are supported. Keep the built-in browser flow unchanged;
  `configure_recovery_codes.py` copies it to `core-browser`, retains the
  conditional user-configured second-factor gate, and makes OTP and recovery
  codes alternative executions. The script registers and enables the built-in
  recovery-code required action and can be rerun. A private PostgreSQL backup
  preceded the local Keycloak database upgrade. Production upgrades require
  their own backup and validation. See the
  [Keycloak recovery-code support announcement](https://www.keycloak.org/2025/10/recovery-codes)
  and [26.3 upgrade guide](https://www.keycloak.org/docs/26.3.5/upgrading/).
- Constraints: Production credentials, TLS and issuer/audience configuration must be externally managed.
- UI boundary: Core styles Keycloak's provider-generated field macros in its
  login theme and preserves Keycloak's form actions, validation, and password
  visibility behavior. Next.js onboarding uses matching input tokens without
  collecting identity credentials.
