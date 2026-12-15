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
- Security and account lifecycle follow-up (2026-12-15): Require refresh-token
  rotation with zero token reuse, retain authentication audit events, and send
  verified users security emails for credential/MFA changes and successful
  logins from a previously unseen source IP. The source-IP comparison is a
  risk signal, not geo-location or device recognition. Core account deletion
  disables and anonymizes the application identity, removes memberships,
  records workspace audit events, revokes all Core dashboard sessions for the
  subject, and blocks further API authorization. A durable worker deletes the
  upstream Keycloak identity through a dedicated service client with the
  `manage-users` role and retries failures. Workspace ownership must be
  transferred first. The API returns 503 before mutation when the deletion
  client is unconfigured. A disposable Chromium account-deletion flow completed
  through the worker and Keycloak Admin API locally. Dashboard security
  settings expose a per-identity session inventory and selective/all-session
  revocation; Redis indexes use hashed subjects and session keys, and
  UI-visible record IDs are non-bearer identifiers. Provider-session
  invalidation after deletion passed later local acceptance; production email
  delivery still needs external acceptance. See
  [flow 81](../../flowcharts/81-account-deletion.md).
- Workspace route protection follow-up (2026-12-15): The Next.js server layout
  validates the opaque session against Redis before rendering workspace pages.
  The BFF independently validates the session for every API request; FastAPI
  remains authoritative for workspace and permission checks. Server-side
  environment resolution fails closed in a production Node runtime when app
  environment labels are absent. Explicit local development remains the only
  authentication bypass.
- Expired-action recovery follow-up (2026-12-16): Keep verification and
  password action links in Keycloak. For admin-issued links that have no client
  context after expiry, the Core theme reads `CORE_DASHBOARD_URL` through
  `theme.properties` and offers a fresh dashboard sign-in. Compose supplies the
  dashboard origin to Keycloak; the configured Keycloak client base URL is
  aligned with that origin for lost-cookie restarts. The browser acceptance uses
  one-second admin action links, a fresh verification link in another tab, and
  an actual missing `KC_RESTART` cookie. The dashboard creates a new OIDC
  transaction rather than restoring the expired one. See flowchart 27.
- Security-alert and deletion acceptance (2026-12-16): Live local browser and
  Keycloak checks confirmed password-change and TOTP-enrollment emails,
  a changed-source-address login email, and rejection of a pre-deletion
  refresh token after Core's worker deleted the upstream identity. The
  changed-address check remains an IP comparison, not device or geographic
  anomaly detection. See flowchart 81.
- Login-risk and immediate revocation follow-up (2026-12-16): Keycloak's event
  listener evaluates changed source address, a hash of bounded User-Agent and
  language headers, changed GeoIP country, implausible travel between GeoIP
  city centers, and three recent failed attempts before successful sign-in.
  Signals generate notification email and do not automatically deny a login.
  Device recognition is a browser-header heuristic; country and distance
  require a maintained City-format MMDB file mounted read-only at
  `/opt/keycloak/geoip/GeoLite2-City.mmdb`. Missing or unmapped GeoIP data
  disables only the geographic signals. The raw browser headers are never
  stored; Keycloak retains at most ten hashes per user. The database is an
  operational dependency and must be refreshed separately without committing
  licensed data. See flowchart 82.
- Direct API logout records a hashed per-subject Redis cutoff before invoking
  Keycloak Admin API session logout. Every bearer-authenticated API request
  checks that cutoff after JWT signature validation and fails closed if Redis
  is unavailable. Tokens issued at or before the cutoff are rejected with 401;
  the cutoff expires after the maximum accepted access-token lifetime plus
  skew and margin. FastAPI rejects JWTs longer-lived than the configured
  maximum (300 seconds by default), which must match the realm policy. This
  closes the post-logout access-token window for direct API requests without
  storing raw tokens. See flowchart 26.
