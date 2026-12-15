# Authentication Audit

Status: **IN_PROGRESS: local auth flows and account-deletion pipeline implemented; external federation and production delivery remain open**

Audit date: 2026-12-16

## 2026-12-16 login-risk and access-token revocation follow-up

- The Keycloak listener now combines changed source address, hashed browser
  headers, changed GeoIP country, implausible travel between mapped city
  centers, and three recent failed attempts before successful sign-in. Its
  notification is advisory and does not alter Keycloak's access decision.
  Raw browser headers are not persisted; at most ten hashes are retained.
- A real Chromium test with a disposable account and a public dummy MMDB
  passed browser, failed-attempt, country, and travel alerts. It also proved
  that a bearer token accepted before direct API logout receives 401
  immediately afterward, while Keycloak rejects its old refresh token. The
  disposable account and client were deleted.
- FastAPI checks a Redis subject cutoff on every validated bearer request and
  fails closed if Redis is unavailable. Logout writes the cutoff before asking
  Keycloak to end provider sessions. The API enforces a configurable maximum
  access-token lifetime; the cutoff remains until all accepted older tokens
  have expired. Focused tests passed 16/16, targeted Ruff/format/Pyright passed,
  dashboard Prettier/ESLint/typecheck passed, and Compose configuration passed.
  The broader Python suite passed 697 tests with 24 infrastructure or opt-in
  skips; no authentication test was skipped. Dashboard unit tests passed 212/212
  across 50 files, and dashboard lint passed. Full Ruff, formatting, and
  Pyright checks passed.
- A clean `docker compose build api` succeeded after the previous Debian
  mirror stall. The clean image was activated locally; API and Keycloak are
  healthy. This is local image and runtime acceptance, not a production deploy.
- Geographic alerts require a current, licensed City MMDB. The local test
  file has dummy data and cannot verify real-world location accuracy or
  production data updates. The owner confirmed no production deployment exists
  yet. External sender delivery and
  authorized external-provider accounts remain separate acceptance gates.

## 2026-12-16 expired-action recovery acceptance

- A real Chromium suite passed 3/3 against local Keycloak, Mailpit, and the
  dashboard. It verified genuinely expired one-second verification and password
  action links, a fresh verification link opened in another tab, successful
  authenticated dashboard return, fresh password recovery, and recovery after
  clearing Keycloak restart cookies. Disposable users were removed.
- The run found two local gaps: admin-issued expired links lacked a client
  context and therefore omitted the primary restart link; the configured
  dashboard client base URL still targeted port 3001 while the dashboard ran on
  port 3000. The Core theme now supplies a configured dashboard fallback, and
  local configuration and defaults point to port 3000.

## 2026-12-16 security alert and deletion acceptance

- Live local Chromium recovery and MFA flows delivered password-change and
  authenticator-enrollment security emails to Mailpit. A disposable local
  password-grant test client signed in from two forwarded source addresses:
  the second address delivered one changed-network email, while a repeated
  login from that address delivered no duplicate. The test client and user were
  removed. This checks the configured source-IP heuristic, not device or
  location intelligence.
- The disposable registration-to-worker account-deletion flow completed again.
  Keycloak rejected a refresh token issued before the upstream identity was
  deleted. The test client and account were removed. P03-16's local acceptance
  is complete; production SMTP remains unverified.
- Final verification: expired-action Chromium 3/3, MFA 1/1, changed-network
  alert 1/1, account-deletion 1/1, focused Keycloak configuration tests 15/15,
  Prettier, dashboard lint/typecheck, Compose configuration, and
  `git diff --check` passed. API and Keycloak health checks passed and the
  dashboard returned HTTP 200. Admin API inventory found no disposable test
  users or clients left from these runs.

## 2026-12-15 follow-up verification

- `POST /api/v1/auth/logout` now requires a user identity and calls Keycloak's
  Admin API to end all provider sessions for that identity. It returns a 503
  instead of claiming success when the provider cannot revoke them. The
  configured local service client returned 204 for a disposable identity; the
  identity was removed after the check. The dashboard's normal logout still
  removes its opaque Redis session and redirects through Keycloak logout.
  At this point, API clients had to discard the bearer access token after
  logout. The 2026-12-16 Redis cutoff above closes that acceptance gap.
  After local API activation, a disposable Keycloak user and test client obtained
  access/refresh tokens, called the live API logout endpoint, and confirmed
  Keycloak rejected the old refresh token. Both resources were removed.
- A route-policy regression test confirms that every domain route is either
  authenticated or one of eight explicitly public routes, and every route
  containing a workspace ID resolves workspace context and a permission gate.
  Lifecycle routes for suspended workspaces use the lifecycle context and
  explicit read/update/delete permission dependencies, with separate owner
  checks on mutations.
- Workspace pages now validate the opaque session against Redis in the
  server-rendered route layout before rendering the dashboard shell. The BFF
  continues to authenticate each API request independently. Auth environment
  resolution uses the configured app label, and falls back to production when
  `NODE_ENV` is production and both app labels are absent; Redis validation
  errors fail the page request rather than bypassing the guard. Seven focused
  tests cover valid, absent, revoked, and unavailable sessions and environment
  selection.
- The real Chromium password-recovery test now creates and removes a disposable
  local Keycloak client for its pre-reset online/offline sessions. This avoids
  re-enabling the password grant on the production dashboard client. The test
  passed against Keycloak and Mailpit, including delivery of the password-change
  security notification, audit storage, token expiry/replay checks, and
  rejection of both old refresh tokens. Focused Python tests passed 14/14;
  Ruff and Pyright passed.
- Broader verification passed: 664 Python tests with 25 infrastructure-dependent
  skips, 193 dashboard unit tests across 45 files, dashboard lint and
  typecheck, and Compose configuration validation.
- The corrected dashboard production image built and was activated. Dashboard
  and API returned HTTP 200 after recreation; the API health endpoint reported
  healthy. The session and invitation revoke controls have distinct accessible
  labels tied to their respective records.
- This implementation rerun passed 45 focused Python tests and 75 focused
  dashboard auth/session tests. Dashboard typecheck, lint, and formatting
  checks passed. The broader dashboard suite reported 197 passed and four
  failures in `storage-page-holds.test.tsx` (`useRouter` outside the App Router);
  the same four failures reproduce when that storage test file runs alone and
  are outside the authentication changes. Full Pyright reports two existing
  unknown-type errors in `core/workspace_limits.py`; full Ruff reports five
  existing E501 lines in `api/v1/endpoints/workspaces.py`, while the changed
  authorization logic passes the selected Ruff checks.
- Local Mailpit remains the verified email sink. Production SMTP sender
  configuration and an authorized GitHub disposable login are unavailable.
  The tracker records one authorized Google duplicate-email linking flow, but
  that does not complete the provider matrix; confirmation of Google app
  branding and the remaining live provider paths are still open.

## 2026-12-15 implementation update

- Keycloak realm configuration now requires refresh-token rotation with zero
  reuse and retains login, registration, email verification, password, and MFA
  events for seven days. The provider configuration script applies the same
  settings to an existing realm.
- `core-auth-security-notifications` emails verified users after password/MFA
  changes and successful sign-in from a source IP different from the last
  successful sign-in. The IP comparison is a basic heuristic, not device or
  geographic risk analysis. The image compiled, the new Keycloak container
  started healthy with the listener registered, and the idempotent realm setup
  completed. A disposable Chromium registration followed a verification link;
  the `VERIFY_EMAIL` security notification then arrived in Mailpit. The first
  live attempt exposed a FreeMarker escaping error in the alert template,
  corrected from `?html` to `?esc` before the passing rerun.
- Account deletion requires typed confirmation, blocks deletion while the user
  owns a workspace, anonymizes the Core profile, removes memberships, records
  workspace audit events, and revokes all Core browser sessions through a
  subject-hashed Redis revocation marker.
  Protected API requests reject the tombstoned identity immediately. A durable
  job then deletes the upstream Keycloak identity through a configured
  service-account client; failures retry with bounded backoff. Successful
  Keycloak deletion also invalidates the provider identity and its sessions.
  Other session payloads are lazily removed on read or expiry, but cannot be
  used after revocation.
  The service client must be provisioned with the required Keycloak user-delete
  permission and its secret configured only on backend workers.
- Users can now inspect active Core sessions and revoke a single session or all
  sessions. The Redis index is keyed by a hash of the identity subject and maps
  random non-bearer record IDs to hashed opaque-session keys. The session list
  contains only creation/refresh timestamps and a bounded, control-character-
  stripped user-agent string; access tokens, refresh tokens, and cookie values
  are never returned. Dashboard session expiry remains 30 minutes.
- Focused local test evidence: 45 Python auth/provider/deletion tests and 75
  dashboard OIDC/session/account/refresh tests passed. Dashboard lint,
  typecheck, and Prettier passed. The deletion worker has unit coverage; a
  disposable local Keycloak identity was deleted with the service-client token
and confirmed absent. The completion report records a disposable local
Chromium acceptance of the queued API-to-worker deletion flow; provider
session invalidation and production email delivery remain open.

## Latest verified state

- Local Keycloak is pinned to 26.3.5. Its supported recovery-code required
  action and editable `core-browser` MFA flow are configured by
  `infrastructure/keycloak/configure_recovery_codes.py`. The script was run
  twice successfully to check idempotence. A private database backup preceded
  the local upgrade; no persistent volume was removed.
- Disposable Chromium browser users completed TOTP enrollment, generated
  recovery codes, signed in with TOTP and recovery code, and were deleted in
  teardown. The latest 1/1 flow also verified invalid TOTP, invalid and
  consumed recovery codes, Axe-clean associated errors, lost-factor recovery,
  session revocation, required re-enrollment, and both replacement sign-in
  methods. Recovery-code copy/download actions also passed. The setup page
  uses Core theme tokens after inherited Keycloak markup failed dark-mode
  contrast checks.
- Conditional enrollment is controlled by Keycloak's per-user required
  actions; users without an enrollment action continue through the conditional
  browser flow. The focused test rejects an invalid setup code with an inline
  accessible error, requires recovery-code acknowledgement, and verifies a
  persisted `UPDATE_TOTP` event without exposing TOTP or recovery secrets.
- Authenticator and recovery-code challenge failures remain on their Keycloak
  forms, mark the relevant field invalid, and associate error feedback with
  that field. Full authenticator codes can be pasted. Keycloak's configured
  brute-force protection controls retry limits.
- Losing all MFA factors requires an operator-led recovery through
  `infrastructure/keycloak/recover_lost_mfa.py`; this is not a self-service
  MFA bypass. The operation requires a verified account, case reference, and
  explicit identity-verification and approval confirmations. It revokes
  sessions, removes only OTP and recovery-code credentials, clears brute-force
  state, and requires both enrollment actions. Keycloak admin events are
  enabled without event details, and the operator command emits a structured
  case record without credential secrets.
- Registration presents one password input and passed an actual disposable
  Keycloak registration submission; the test deleted that account. Keycloak's
  server validator still receives the matching hidden confirmation value.
- Google and GitHub brokers are enabled in the live realm with `trustEmail=false`.
  The tracker records a live Google duplicate-email linking flow. The full
  Google provider matrix and OAuth-app branding confirmation remain open.
  GitHub's redirect and simulated cancellation are verified, but an authorized
  callback, real cancellation, and account linking remain unverified.
- Workspace settings already provide invitation send/list/revoke controls and
  surface email delivery status. Invitation delivery through local Mailpit is
  verified; production SMTP/domain delivery is not.
- The final 48-case viewport/Axe/screenshot matrix passed 6/6 Chromium
  tests after the Keycloak and registration changes. Screenshots are in
  `docs/authentication/screenshots/`. Another 64 MFA setup/challenge cases
  passed in both themes and all eight widths, making 112 screenshots total;
  generated secrets are masked. Visual review led to hiding the empty
  stacked decorative panel at tablet widths and below, labeling the OTP
  username field, and separating OTP inputs from the Verify button.
- PostgreSQL, Redis, and Qdrant are healthy in Compose. Their in-network
  integration checks pass; MinIO remains unavailable.

The older audit sections below record earlier observations and should be read
with this latest state.

## Existing functionality

- Keycloak owns registration, password authentication, password recovery/reset,
  email verification, TOTP/recovery-code MFA, and identity-broker redirects.
- The Keycloak realm uses registration, email verification, password reset,
  remember-me, brute-force protection, and a 12-character password policy.
- Refresh-token rotation is required with no reuse, and selected login,
  registration, verification, password, and MFA events are retained for seven
  days.
- A Keycloak listener emails verified users after password/MFA changes and
  successful sign-in from a changed source IP. The alert signal is not a
  device or geo-location risk score.
- The realm stores `UPDATE_TOTP` user events so successful authenticator
  enrollment has an auditable event record. Recovery-code setup is separately
  gated by the Keycloak required action and a required user acknowledgement.
- Password recovery uses a copied Keycloak reset flow with a cluster-shared
  fixed-window throttle (three requests per account and twenty per source
  address per 15 minutes). Unknown, disabled, throttled, and email-delivery
  failure paths use the same confirmation and do not send a reset link.
- Recovery links are Keycloak-signed, single-use action tokens with a
  15-minute lifespan. Invalid or consumed links offer a fresh recovery request.
  The password policy is shown beside the new-password form.
- The focused local Chromium acceptance verifies the exact 900-second token
  claim, per-account email limit, generic unknown-account response, token
  replay rejection, audit event, online/offline session revocation, and
  successful sign-in with the new password.
- The password-update event listener revokes all online and offline user
  sessions. Keycloak persists selected authentication and credential events
  for seven days; event details are not enabled for administrative events.
- The Next.js application starts authorization-code/OIDC flows with
  PKCE S256, state, nonce, secure flow cookies, and same-origin return paths.
- The callback atomically consumes the authorization transaction from Redis,
  validates the nonce, exchanges the code, verifies the signed RS256 ID token,
  provisions the application identity, and stores access/refresh tokens in
  Redis behind an opaque HttpOnly session cookie.
- The API/backend proxy validates bearer tokens, refreshes sessions on upstream
  401 responses, enforces an allowlisted proxy path set, and applies CSRF/origin
  checks to state-changing proxy requests.
- FastAPI provisions application users, resolves workspace memberships, and
  enforces workspace and role permissions.
- Workspace creation, invitation preview/acceptance, logout, theme persistence,
  motion preference, shared authentication templates, and centralized dashboard
  notifications are implemented.
- Workspace settings now support create, list, and revoke invitation workflows
  against real API endpoints. SMTP/Mailpit invitation delivery is implemented
  through configurable settings and reports sent/failed status without exposing
  secrets or SMTP credentials.
- Google and GitHub provisioning is implemented through a secret-reading,
  alias-protected Admin API script. The UI renders brokers only when enabled.
- The live local realm has been synchronized for Core display/theme, SMTP
  sender settings, password policy, and local dashboard callbacks, including
  the isolated E2E port.
- Account deletion disables and anonymizes the Core application identity,
  removes workspace memberships, writes workspace audit events, revokes all
  Core dashboard sessions, and queues durable upstream Keycloak deletion.
  Protected API authorization rejects the account before the async deletion
  runs. The worker retries provider failures; live service-account permission,
  provider deletion, and session invalidation still require acceptance.

## Missing functionality

- Google and GitHub providers are enabled locally. GitHub's OAuth authorization
  redirect and simulated broker cancellation are verified, but successful
  authorized callbacks, real user-authorized cancellation, and GitHub
  account-linking/duplicate-email behavior remain unverified.
- Microsoft is not configured and is excluded from provider presentation.
- Disposable local accounts cover password registration and MFA. Authorized
  Google account linking was verified separately; no authorized GitHub test
  account is available for callback and linking acceptance.
- SMTP delivery uses local Mailpit; production SMTP/provider configuration is
  not verified.
- Production invitation-email delivery remains unverified; the management UI
  and local Mailpit delivery are implemented.
- Several authentication state transitions are implicit in provider responses
  rather than represented by one application-owned state machine; this is
  intentional because Keycloak remains the authoritative authentication state.
- MFA management remains in the Keycloak account console rather than a native
  dashboard workflow.
- Account deletion is queued for upstream Keycloak removal. All Core dashboard
  sessions are logically revoked through a hashed Redis generation marker;
  session payloads are lazily deleted on read or expiry rather than enumerated
  and eagerly removed.
- Browser recognition uses hashed User-Agent and language headers, which can
  change when software updates and cannot establish a physical device's
  identity. GeoIP data is approximate; those signals notify rather than block.
- Advanced identity-provider account merging remains provider-managed.

## Disconnected or stale components

- The checked-in realm and live configuration allow localhost dashboard
  callbacks on ports 3000/3001 and the isolated E2E port 3100.
- The live realm display name, login theme, email theme, realm SMTP sender,
  password policy, and dashboard client callbacks were synchronized during this
  audit.
- The completion report records both historical live-state observations and
  the later verified GitHub broker redirect/cancellation result; neither is an
  authorized GitHub callback.
- No provider secrets or provider state are stored in source or browser storage.

## Incorrect states and UI defects

- Legacy fake password placeholders in the Keycloak login field were replaced
  with `Enter your password`.
- Authentication textboxes now use 48px desktop/50px mobile heights and 8px
  radii through the shared Keycloak CSS and dashboard form-field styles.
- Password visibility controls remain inside one unified input container and
  preserve independent show/hide state.
- Social provider presentation is allowlisted to Google/GitHub only.
- Mobile auth hides the decorative panel below 600px and preserves the form.

## Security findings

- No custom password endpoint exists.
- The callback validates state, nonce, issuer, audience, RS256, required claims,
  and expiry.
- The Next.js proxy refreshes access tokens after an upstream 401 and does not
  expose raw bearer tokens to application components.
- Access/refresh/OIDC flow cookies are server-controlled; passwords, OTP codes,
  recovery codes, and reset tokens are not persisted in browser storage.
- The API debug/testing bypass is development/test-only and must not be enabled
  in production.
- Provider secrets are excluded from `NEXT_PUBLIC_*` variables and source.
- Account-linking behavior remains Keycloak-controlled and must not be altered
  to link solely on email.

## Duplicates

- One shared Keycloak `template.ftl` and one `core-auth.css` cover provider,
  registration, recovery, reset, verification, OTP, TOTP, recovery-code, info,
  and error states.
- Next.js uses the existing OIDC routes and proxy rather than a separate
  password login API.
- Workspace creation remains the only Next.js onboarding form and uses the real
  `/api/v1/workspaces` contract.

## Missing migrations

No authentication-specific database migration was identified as required:
Keycloak credentials and sessions remain outside PostgreSQL application models,
while application users, memberships, workspaces, and invitations use existing
database models and migrations.

## Remaining human/external verification

- Authorized GitHub sign-in callback, account linking, duplicate-email
  behavior, and user-authorized cancellation/outage behavior.
- Confirmation that the Google OAuth app branding shown at sign-in is the
  intended app.
- Production SMTP credentials and production email-domain authentication.
- MinIO image availability: the configured Quay image returns 401 and the
  official Docker Hub pull is denied. Do not bypass registry authorization.

## External blockers

1. An authorized disposable GitHub test account for successful callback,
   account linking, duplicate-email, and user-authorized cancellation/error
   verification.
2. Confirm the Google sign-in page's OAuth-app branding before authorizing a
   real callback test.
3. Production SMTP credentials and sender-domain authentication.
4. An accessible approved MinIO image source.

## Verification evidence

- Google and GitHub providers are enabled in the live realm. The GitHub
  provider redirects to GitHub's OAuth authorization flow with the broker
  callback URI and `read:user user:email` scopes. A simulated `access_denied`
  response at the live Keycloak broker returns to its sign-in page with an
  accessible provider-specific notice. This did not complete GitHub
  authorization; an authorized callback and account-linking flow remain
  untested.
- Disposable local Keycloak flows verified password login, registration,
  email verification, password recovery, TOTP enrollment/valid-code sign-in,
  recovery-code generation/sign-in, and invitation email delivery through
  Mailpit.
- The 48-case Chromium viewport/Axe/screenshot matrix passed for sign-in,
  registration, and recovery in light/dark themes at 320, 360, 390, 430, 768,
  1024, 1440, and 1920px.
- A newer live GitHub broker acceptance verified the authorization redirect
  and simulated cancellation. See the dedicated GitHub broker section below;
  this does not complete the authorized callback matrix.
- Dashboard lint and typecheck passed; 64 Vitest tests passed.
- `uv run pytest --no-cov`: 101 passed, 4 skipped. The skips are the
  host-side infrastructure checks, whose endpoints are unavailable outside
  the isolated Compose network.
- From a one-off API container on that network, PostgreSQL, Redis, and Qdrant
  integration tests passed (3 passed); MinIO was skipped because its service
  image is unavailable.
- Default `uv run pytest` ran the tests but failed the existing coverage gate:
  53.30% coverage against a 70% threshold.
- Google showed no callback mismatch in the latest browser check, but its
  displayed OAuth-app branding still needs confirmation. No production SMTP
  configuration or approved MinIO image is available.

## Authentication recovery investigation

The button label was visually offset because the arrow SVG participated in the
same centered flex row as the label. The combined label-and-arrow width was
centered, not the label itself. The shared primary-button styles now position
the arrow independently, keeping text centered for button and anchor elements.

The live local Keycloak flow was inspected at `localhost:8080` with the
dashboard at `localhost:3001`:

- Keycloak issued a host-only `KC_RESTART` cookie with
  `Path=/realms/data-platform/`, `Secure`, `HttpOnly`, and `SameSite=None`.
- A browser request to the active Keycloak login action included `KC_RESTART`.
  The current local hostname/path configuration therefore does not explain a
  missing cookie in that active flow.
- Replaying the Keycloak restart action without that cookie returned HTTP 400
  and rendered the technical “Restart login cookie not found” message.
- Recent Keycloak events include `expired_code` with
  `restart_after_timeout=true`. Those events establish that expired
  authorization codes reached Keycloak's restart path, but do not record why a
  particular browser omitted its restart cookie.
- The prior expired-page action reused `loginRestartFlowUrl`, which depends on
  that Keycloak restart cookie and cannot create a new OIDC transaction. Error
  and expired-session recovery now starts through the dashboard login route,
  generating fresh state, nonce, PKCE verifier/challenge, and a per-transaction
  HttpOnly cookie.
- The prior dashboard OIDC flow used the same four cookie names in every tab.
  That design was superseded by diagram 26: the PKCE verifier, nonce, and safe
  return path are now stored in Redis under the transaction state and consumed
  atomically by the callback. The browser does not receive transaction cookies
  or OIDC tokens; it receives only an opaque session cookie after provisioning
  and Redis session persistence succeed.

The precise browser-side reason for the historical missing `KC_RESTART`
cookie remains unproven: retained Keycloak events do not include a browser
cookie rejection/expiry reason, and no failed-request HAR or cookie snapshot
was available. Cookie domain, SameSite, and Secure settings have not been
weakened. Local password/MFA sign-in and the full responsive matrix are now
verified separately. Reproducing the historical expired-flow cookie loss,
multi-tab behavior, and a successful sign-in after the specific restart
recovery path remain open.

## Latest recovery UI verification

The local dashboard recovery page was inspected after the UI changes:

- Desktop screenshots were captured at 1024×768 in light and dark themes.
- A mobile screenshot was captured at 320×760. The page had no horizontal
  overflow; the primary action remained 48px high.
- The restart-cookie icon has a 48×48px transparent container and a centered
  24×24px outline glyph. The primary action label measured centered in its
  48px button in both the dashboard and the live Keycloak sign-in form.
- Clicking `Restart sign-in` reached the configured Keycloak authorization
  endpoint with the dashboard callback URI, `response_type=code`, fresh state
  and nonce values, and an S256 PKCE challenge. This verifies transaction
  initiation, not successful credential entry or dashboard access.
- A direct local Keycloak restart request without a complete expired-action
  URL redirected to a fresh sign-in screen. It did not reproduce the original
  missing-cookie error page, so it does not add evidence for the historical
  browser-side cookie loss.
- A local invalid-client request rendered the shared Keycloak error macro with
  safe copy and no raw provider detail. This exposed and verified a
  `MessageFormat` escaping fix so apostrophes display correctly in the English
  message bundle.

The responsive authentication screenshots are persisted in
`docs/authentication/screenshots/`; the original technical error page was not
captured before the fix. Expired password/email links, multi-tab browser
behavior, and a successful sign-in after this specific restart recovery path
remain unverified. The missing `KC_RESTART` cause remains unproven, so the
overall phase status remains **IN_PROGRESS**.

## 2026-12-09 authentication failure recovery

- Keycloak's generic action-link error now explains both verification-email
  resend and password-reset recovery instead of labeling every invalid link a
  password-reset link. Its generic error guidance also covers the callback
  behavior observed for invalid links. Recovery remains within Keycloak; no
  unauthenticated account lookup or resend endpoint was added.
- Dashboard `invalid_transaction` guidance directs users with expired
  verification or password-recovery links to restart sign-in and request a new
  link. OIDC callback failures preserve only a validated same-origin return
  path, and restricted provisioning failures map to the support-facing
  account-disabled recovery.
- Chromium acceptance passed for invalid-password retry, registration
  verification-email resend with a second message confirmed in Mailpit, and
  invalid/replayed password-reset links. Dashboard tests verify all auth error
  actions, safe return destinations, and restricted-account callback handling.
- The actual expired-token timeout, historical `KC_RESTART` cookie-loss
  scenario, successful full sign-in after that recovery, and multi-tab browser
  completion remain unverified. This work does not close P03-04.

Latest dashboard verification for this recovery work: 125 Vitest tests passed,
dashboard lint and typecheck passed, and the production dashboard build and
`docker compose config --quiet` passed. Three focused Chromium browser tests
passed across password recovery, registration resend, and invalid credentials.

## 2026-12-09 GitHub broker verification

The live Keycloak realm has the GitHub identity provider enabled with OAuth
client credentials configured, `read:user user:email` scope, `trustEmail`
disabled, and provider-token storage disabled. The browser test follows the
real broker redirect to GitHub and verifies the public authorization parameters
and registered Keycloak broker callback. It then submits a simulated
`access_denied` result to the broker callback; Keycloak returns to its login
screen with an accessible GitHub-specific error and no dashboard session.

The provider-configuration tests also assert that GitHub email is not trusted
automatically, provider tokens are not stored, and the provider is not
configured as link-only. These checks do not prove a successful OAuth callback
or identity linking. An authorized GitHub account is still required to test
those flows, duplicate-email behavior, and actual user cancellation.

## 2026-12-15 account deletion and session verification

- Core account deletion now requires ownership transfer, anonymizes the Core
  account, removes memberships, writes workspace audit records, and queues a
  durable Keycloak deletion job in the same transaction. The dashboard revokes
  the subject's Core sessions and clears its cookie after the API accepts the
  request. The worker retries provider failures with backoff. The API returns
  503 without mutation if the dedicated deletion client is not configured.
- The local Keycloak service client was configured with a generated secret and
  the `manage-users` administration role. A disposable user was created,
  deleted through the service-client token, and confirmed absent by the admin
  API. The test account was removed. The test used local Keycloak and did not
  exercise the full Core database queue or dashboard route end to end.
- Four provider-protocol tests and eleven API authentication tests passed with
  `uv run pytest --no-cov`. The live PostgreSQL schema upgraded through the
  identity-deletion migration. The focused default-coverage invocation ran the
  tests but failed its 70% whole-project gate (about 33%). Dashboard Vitest
  passed 193 tests in 45 files; lint and typecheck passed. The full Python
  `--no-cov` suite passed 655 tests with 25 infrastructure skips, and Ruff
  check/format plus Pyright passed. The dashboard production build passed
  after the final settings copy change.

The final whole-project coverage run after deployment passed: 656 Python
tests, 25 infrastructure skips, and 71% line coverage. Keycloak, API, worker,
scheduler, and dashboard containers were recreated with persistent volumes
preserved; API health and dashboard homepage returned HTTP 200. A disposable
Chromium account completed registration, email verification, security email
delivery, dashboard account deletion, and worker-driven Keycloak identity
deletion. The admin API confirmed the identity absent; the database records one
completed deletion job and the worker logged its completion. The test account
was removed, and no real user account was deleted.

Live browser acceptance command: `CORE_VERIFY_ACCOUNT_DELETION=1
CORE_KEYCLOAK_E2E_URL=http://127.0.0.1:3000/api/auth/login
CORE_E2E_EXTERNAL_SERVER=1 CORE_E2E_PORT=3000 pnpm --dir apps/dashboard exec
playwright test tests/e2e/keycloak-registration-submit.spec.ts
--project=chromium` (1 passed). It requires local Keycloak, Mailpit, API,
worker, scheduler, dashboard, and administrator test setup. The test creates
and removes only a disposable account.
  Google and GitHub callback/linking verification remains blocked because
  provider test user logins are unavailable.

At the earlier recovery UI review, dashboard lint and typecheck passed and
64 Vitest tests passed. Current recovery acceptance evidence is recorded above.
