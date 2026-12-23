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
- Fresh realm recovery setup: Discover the copied conditional OTP subflow by
  its execution hierarchy, not its display name. Keycloak may label the
  same flow Conditional 2FA. If the required gate and OTP form are absent
  or ambiguous, leave the active browser flow unchanged.
- MFA enrollment audit follow-up (2026-12-09): Keep enrollment conditional
  through per-user Keycloak required actions instead of forcing it on every
  account. The recovery-code setup script enables the `UPDATE_TOTP` event and
  the local acceptance verifies that Keycloak persists it without TOTP or
  recovery secrets. The built-in recovery-code page requires explicit user
  acknowledgement before completing enrollment. Provisioning assigns both
  `CONFIGURE_TOTP` and `CONFIGURE_RECOVERY_AUTHN_CODES` to accounts that must
  complete the full enrollment path.
- MFA challenge and lost-factor recovery follow-up (2026-12-09): Keep TOTP and
  one-time recovery codes as Keycloak-owned MFA alternatives. Invalid and
  consumed factors stay in the challenge flow and use Keycloak brute-force
  limits; the Core theme accepts pasted authenticator codes and associates
  challenge errors accessibly. Lost access to every factor is an operator-led
  recovery, not an end-user bypass. `recover_lost_mfa.py` requires an exact
  verified account, an approved case reference, explicit independent-identity
  verification and recovery-approval confirmations, revokes sessions, removes
  only OTP/recovery credentials, clears brute-force state, and assigns both
  enrollment required actions. Keycloak admin events capture mutations with
  event details disabled; the command emits a structured case record without
  credential secrets. See flowchart 22.
- Constraints: Production credentials, TLS and issuer/audience configuration must be externally managed.
- UI boundary: Core styles Keycloak's provider-generated field macros in its
  login theme and preserves Keycloak's form actions, validation, and password
  visibility behavior. Next.js onboarding uses matching input tokens without
  collecting identity credentials.
- Password recovery follow-up: Keep the reset flow inside Keycloak. The
  `password-recovery` provider adds distributed fixed-window limits (three
  requests per account and twenty per source address per 15 minutes), handles
  successful password-update events by removing online and offline sessions,
  and relies on Keycloak's persisted event store for reset audit records. The
  custom provider is built into the pinned Keycloak image by
  `infrastructure/keycloak/Dockerfile`; run
  `python3 infrastructure/keycloak/configure_password_recovery.py` after
  Keycloak is available to install the idempotent reset-flow execution and
  realm configuration. Recovery action tokens use Keycloak's configured
  lifespan and are single-use. The configured local Mailpit SMTP endpoint is development-only;
  production SMTP and sender-domain authentication remain operational
  prerequisites.
- OIDC session and provisioning follow-up (2026-12-09): Keep PKCE verifier,
  state, nonce, access token, and refresh token server-side in Redis. OIDC
  transactions are state-keyed, single-use, and expire after ten minutes.
  Authenticated sessions use a random opaque browser cookie; Redis stores the
  token pair behind a hash key with a 30-minute TTL. The callback validates the
  ID token, then calls FastAPI `/api/v1/auth/provision` before creating the
  session. FastAPI validates the access token, synchronizes the identity, and
  resolves active workspace roles and permissions from PostgreSQL. Redis
  failures stop login and protected requests fail closed. Compose connects
  Next.js to Redis only through the isolated `auth_sessions` network; production
  deployments must configure `REDIS_URL` with the required authentication and
  TLS. See [flow 26](../../flowcharts/26-phase03-oidc-session-provisioning.md).

- Dashboard session inventory follow-up: track new verified issuer/subject
  sessions in a generation-scoped Redis sorted set. Inventory returns only
  hashed opaque handles, current-session status, creation time and remaining
  expiry, not browser tokens, browser/device guesses, or location. Creation
  enforces a limit of 100 live tracked sessions per identity generation.
  Expired or deleted records are pruned. A refresh preserves creation time
  and renews the inventory entry under the existing fenced refresh operation.
  Other-session revocation checks the authenticated caller and target within
  one Redis operation, refuses the current session, and prevents an in-flight
  refresh from resurrecting a deleted target. Settings → Dashboard sessions
  distinguishes this application inventory from identity-provider session
  management. Older sessions must sign in again for inventory; revocation of
  all tracked sessions is not provider-wide logout or API credential revocation.
  No provider-side metadata or device claims are inferred.

- Password recovery / MFA boundary: the copied `core-reset-credentials` flow
  must not replace an already-enrolled authenticator on the basis of an email
  password-reset link. The configuration script identifies the dedicated stock
  conditional OTP-reset branch by its exact child providers and disables that
  branch and its reset action. Unexpected authentication checks stop configuration
  rather than being disabled. Password reset retains enrolled TOTP and recovery
  factors; lost-all-factor recovery remains an approved operator procedure.
  Refresh and sign-in after recovery are separately verified; provider session
  revocation does not imply an immediately revoked independently issued JWT.
  The Core login-method selector uses a single native form with named submit
  buttons, keyboard activation and accessible help text instead of inherited
  click-only controls.
