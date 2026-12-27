# Phase 03: Authentication

Login-risk and logout follow-up (2026-12-16): Keycloak now evaluates changed
network, hashed browser-header, mapped-country, implausible-travel, and recent
failed-attempt signals for advisory security emails. A live disposable Chromium
test passed those paths with a dummy City MMDB. A maintained real City MMDB is
required for production geographic coverage. Direct API logout now places a
Redis subject cutoff before upstream session revocation; live acceptance
confirmed 401 for the old access token immediately after logout and rejection
of its refresh token. The clean API image build and local runtime passed. The
production deployment and real GeoIP data remain external acceptance
requirements; the owner confirmed no production deployment exists yet. See
[ADR-013](../architecture/decisions/ADR-013-keycloak-oidc.md),
[flow 82](../../flowcharts/82-phase03-login-risk-signals.md), and the
[GeoIP operations guide](../authentication/GEOIP_OPERATIONS.md).

Expired-action follow-up (2026-12-16): local Chromium acceptance passed 3/3
for genuinely expired verification and password action links, fresh verification
in another tab, authenticated dashboard return, and lost `KC_RESTART` recovery.
The Core Keycloak theme now has a configured dashboard return URL when an
expired admin-issued action has no client context. The local Keycloak dashboard
client base URL was aligned with the running dashboard on port 3000. P03-04 is
locally complete; authorized provider callbacks and production mail remain
external acceptance work.

Account-security acceptance (2026-12-16): password-change and TOTP-enrollment
security emails reached local Mailpit. A disposable test client signed in from
two forwarded source addresses; the second address triggered one network-alert
email and repeating it triggered none. A disposable registration proceeded
through Core account deletion and worker-driven Keycloak deletion; Keycloak
rejected a refresh token issued before deletion. P03-16 is locally complete.
The changed-address signal is limited to source IP. External provider-account
callbacks and production sender-domain delivery remain unverified.

Current follow-up (2026-12-15): the direct FastAPI logout endpoint now ends
all Keycloak provider sessions for the authenticated user through the configured
backend service client and fails closed if revocation fails. A disposable local
identity confirmed the service-client logout operation. The protected-route
policy has automated coverage. Chromium password recovery passed with a
disposable local test client and confirmed that the password-change security
email arrived in Mailpit. The production dashboard client retains its disabled
password grant. External provider account callbacks and production SMTP remain
open because no authorized provider test logins or verified sender domain are
available in this environment.

Current infrastructure reconciliation (2026-12-09): the MinIO image and
integration blockers described in the historical status below are resolved
locally by the pinned official-source build and passing Compose object test.
The OIDC callback now consumes PKCE transactions and stores token sessions in
Redis, provisions the application identity/workspace context through FastAPI,
and issues only an opaque browser session cookie. Google duplicate-email
handling and account linking are verified. GitHub's live OAuth authorization
redirect and a simulated broker cancellation are verified locally; an
authorized GitHub callback and production SMTP remain unverified. See the
[remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md) and
[flow 26](../../flowcharts/26-phase03-oidc-session-provisioning.md).

Workspace page layouts now validate the opaque session against Redis on the
server before rendering the dashboard shell. The BFF independently authenticates
each API request, and workspace authorization remains enforced by FastAPI.
Authentication routes resolve the server environment from `APP_ENV` or
`NEXT_PUBLIC_APP_ENV`, falling back to production when `NODE_ENV` is production
and both labels are absent. Only an explicit development environment enables
the local authentication bypass; missing or revoked sessions redirect to the
existing recovery page, while Redis errors fail closed.
FastAPI's lifecycle and suspended-workspace status routes retain the special
lifecycle context but now require the matching `workspace.read`,
`workspace.update`, or `workspace.delete` permission in addition to the
existing owner checks.

Authentication follow-up (2026-12-15): refresh-token rotation is now explicit
in the Keycloak realm and the dashboard rejects refresh responses without a
replacement refresh token. Keycloak retains login, registration, verification,
password, and MFA audit events for seven days. A Keycloak listener emails
verified users after password/MFA changes and after successful sign-in from a
new source IP. Account deletion anonymizes the Core profile, removes workspace
memberships, records workspace-scoped audit events, revokes all Core dashboard
sessions, and refuses accounts that still own a workspace. It queues
durable Keycloak Admin API deletion with retry; the deleted Core identity is
denied protected API access immediately. The worker requires a backend-only
service-account credential with Keycloak user-delete permissions. Live
Keycloak user deletion passed a disposable local dashboard-to-worker acceptance;
Provider-session invalidation after deletion and password/MFA/network-alert
delivery passed later local acceptance; production SMTP still requires external
verification.
Redis session payloads are logically revoked using a hashed subject marker and
are physically removed on read or expiry. Account security settings list
sessions and revoke one session or all sessions; records expose no tokens or
cookie identifiers.

- Objective: Add identity and authorization.
- Scope: OAuth/OIDC boundary, access control, tenant-aware authorization and secure sessions.
- Dependencies: Phase 02 API foundations.
- Planned deliverables: Identity integration and RBAC policy boundaries.
- Architecture references: ADR-008 and security documentation.
- Testing: Identity flows, tenant isolation, access denial and secret handling.
- Acceptance: No cross-tenant access and no credentials in logs or browser assets.
- Definition of done: Implemented and security verified.
- Status: IN_PROGRESS. Local password login/registration, TOTP enrollment and
  valid-code sign-in, conditional MFA enrollment, recovery-code acknowledgement
  and sign-in, invalid/consumed authenticator and recovery-code retry,
  accessible MFA challenge errors, authorized lost-factor recovery with session
  revocation and forced MFA re-enrollment, MFA audit events, invitation
  email delivery and verified-identity membership acceptance, password
  recovery with rate limiting, non-enumerating
  responses, token replay rejection, password-policy feedback, session
  revocation, and the 48-case authentication viewport/accessibility/screenshot
  matrix are verified locally. The focused password-recovery browser acceptance
  also verifies a 900-second reset-token lifetime and successful fresh sign-in.
  Google/GitHub brokers are enabled. Authorized Google duplicate-email
  handling and account linking are verified. The live GitHub broker redirect
  and simulated `access_denied` handling are verified; an authorized GitHub
  callback, real user-authorized cancellation, and GitHub account linking
  remain unverified. Production SMTP and sender-domain configuration remain
  external blockers.
- Authentication failure recovery is mapped across invalid credentials,
  expired verification and reset links, expired or invalid OIDC transactions,
  invalid MFA, restricted accounts, and unavailable identity providers.
  Expired Keycloak action links now explain both verification and password
  recovery paths instead of assuming every link is for a password reset.
  Callback recovery preserves a safe workspace return path, and invalid or
  missing OIDC state never creates a session. See
  [flow 27](../../flowcharts/27-phase03-authentication-failure-recovery.md).
- Infrastructure verification: PostgreSQL, Redis, and Qdrant are healthy in
  the isolated Compose network; their real integration tests pass from a
  one-off API container on that network. Redis-backed OIDC transactions and
  server sessions are verified against a disposable Redis instance. MinIO
  remains available locally through the pinned official-source build and
  passing Compose object test.
- External verification still required: an authorized GitHub account and
  successful callback/account-linking acceptance,
  confirmation of the Google OAuth app branding, production email credentials
  and sender-domain authentication, and production deployment controls.
- Auth error recovery work: LOCALLY ACCEPTED. Keycloak's recovery guidance covers expired verification and password actions, and the dashboard starts a fresh OIDC transaction after a lost restart cookie. Chromium verified invalid-password retry, verification-email resend, invalid/replayed reset links, invalid MFA/recovery codes, genuinely expired one-second action links, multi-tab re-verification, and authenticated dashboard return. Authorized external-provider recovery remains open. See [flow 27](../../flowcharts/27-phase03-authentication-failure-recovery.md) and `docs/authentication/AUTHENTICATION_AUDIT.md`.
- Authentication reference audit: `docs/frontend/AUTHENTICATION_REFERENCE_AUDIT.md`.
- OIDC session boundary: state/nonce/PKCE transactions are single-use and
  expire after ten minutes; access and refresh tokens remain in Redis behind a
  hashed opaque session identifier with a 30-minute TTL. FastAPI provisioning
  runs before session issuance and returns only active authorized workspace
  contexts. Browser cookies contain no OIDC tokens. See ADR-013 and flow 26.
- Authentication textbox audit: `docs/frontend/AUTHENTICATION_TEXTBOX_AUDIT.md`.
- Authentication icon presentation: Error pages use contextual outline icons in centered, transparent 48px slots; the restart-cookie glyph has no background. Theme switching and password visibility retain keyboard-operable controls. The phase remains IN_PROGRESS for the account-dependent flows above.
- Legal extension: Keycloak and dashboard auth footers link to public legal-status routes. No approved Terms version or authoritative acceptance record exists; see `docs/legal/COMPLETION_REPORT.md`. Registration acceptance remains IN_PROGRESS.

- Dashboard session inventory follow-up: Settings includes a server-backed
  inventory of newly tracked Core dashboard sessions and confirmed per-session
  sign-out. Older sessions require fresh sign-in; the inventory does not claim
  device identity, IP, or provider-wide session coverage. Redis authorization
  checks and targeted revocation are atomic and bound to verified issuer and
  subject. The opt-in `session-inventory.integration.test.ts` uses disposable
  Redis only (`CORE_TEST_SESSION_INVENTORY=1` with an explicitly isolated
  `REDIS_URL`); live identity-provider acceptance remains a separate gate.

- December 27 authentication design follow-up (separate branch): all themed
  authentication pages share an unframed, centered single content column. The
  dashboard entry/recovery and Keycloak provider layouts share the same 440px
  bound. No provider actions, field semantics, credential or session policies
  changed. See [local verification](../frontend/AUTHENTICATION_SINGLE_COLUMN_VERIFICATION.md).
  Existing staging and production acceptance gates are unchanged.
