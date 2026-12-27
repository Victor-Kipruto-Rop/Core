# Phase 03: Authentication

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
- Auth error recovery work: PARTIALLY ACCEPTED. Keycloak's generic recovery guidance now covers both expired verification and password-recovery links, and the dashboard's invalid-transaction recovery points users back to the appropriate Keycloak recovery flow while preserving a safe workspace destination. Chromium verified invalid-password retry, verification-email resend through Keycloak/Mailpit, invalid/replayed password-reset links, and invalid MFA/recovery-code retry. The exact expired-action/`KC_RESTART` recovery, multi-tab completion, actual expired-token behavior, and authorized external-provider recovery remain open. See [flow 27](../../flowcharts/27-phase03-authentication-failure-recovery.md) and `docs/authentication/AUTHENTICATION_AUDIT.md`.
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
