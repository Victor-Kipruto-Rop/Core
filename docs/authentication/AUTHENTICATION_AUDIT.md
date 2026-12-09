# Authentication Audit

Status: **IN_PROGRESS — local TOTP/recovery and registration verified; external federation and production delivery remain open**

Audit date: 2026-12-08

## Latest verified state

- Local Keycloak is pinned to 26.3.5. Its supported recovery-code required
  action and editable `core-browser` MFA flow are configured by
  `infrastructure/keycloak/configure_recovery_codes.py`. The script was run
  twice successfully to check idempotence. A private database backup preceded
  the local upgrade; no persistent volume was removed.
- A disposable Chromium browser user completed TOTP enrollment, generated
  recovery codes, signed in with a fresh TOTP, and signed in with a recovery
  code. Copy and download actions also passed; the test deleted the account
  (1/1 passed). The recovery-code setup page now uses Core theme tokens after
  inherited Keycloak markup failed dark-mode contrast checks.
- Registration presents one password input and passed an actual disposable
  Keycloak registration submission; the test deleted that account. Keycloak's
  server validator still receives the matching hidden confirmation value.
- Google and GitHub brokers are enabled in the live realm with `trustEmail=false`.
  Both provider sign-in pages load. Authorized-account callbacks, real
  cancellation/error, and account linking remain unverified. The Google page
  displayed branding that must be confirmed as the intended OAuth app; no
  callback mismatch was observed in the latest check.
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
- The Next.js application starts authorization-code/OIDC flows with
  PKCE S256, state, nonce, secure flow cookies, and same-origin return paths.
- The callback validates the authorization state and nonce, exchanges the code,
  verifies the signed RS256 ID token, and stores access/refresh tokens only in
  HttpOnly cookies.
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

## Missing functionality

- Google and GitHub providers are enabled locally; authorized live callbacks,
  real cancellation/error behavior, and account-linking behavior remain
  unverified.
- Microsoft is not configured and is excluded from provider presentation.
- Disposable local accounts cover password registration and MFA; authorized
  external provider accounts are not available to this test session.
- SMTP delivery uses local Mailpit; production SMTP/provider configuration is
  not verified.
- Production invitation-email delivery remains unverified; the management UI
  and local Mailpit delivery are implemented.
- Several authentication state transitions are implicit in provider responses
  rather than represented by one application-owned state machine; this is
  intentional because Keycloak remains the authoritative authentication state.
- MFA authenticator/recovery-code management after login is not implemented as
  an application dashboard workflow.
- Account deletion/transfer and advanced identity-provider account merging are
  outside the currently implemented scope.

## Disconnected or stale components

- The checked-in realm and live configuration allow localhost dashboard
  callbacks on ports 3000/3001 and the isolated E2E port 3100.
- The live realm display name, login theme, email theme, realm SMTP sender,
  password policy, and dashboard client callbacks were synchronized during this
  audit.
- The completion report still records older live-state observations and must be
  updated to distinguish this audit snapshot from external OAuth blockers.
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

- Authorized Google and GitHub account sign-in callbacks, real provider
  cancellation/outage behavior, account linking, and duplicate-email linking.
- Confirmation that the Google OAuth app branding shown at sign-in is the
  intended app.
- Production SMTP credentials and production email-domain authentication.
- MinIO image availability: the configured Quay image returns 401 and the
  official Docker Hub pull is denied. Do not bypass registry authorization.

## External blockers

1. Authorized Google and GitHub test accounts for successful callbacks,
   cancellation, outage, and account-linking verification.
2. Confirm the Google sign-in page's OAuth-app branding before authorizing a
   real callback test.
3. Production SMTP credentials and sender-domain authentication.
4. An accessible approved MinIO image source.

## Verification evidence

- Google and GitHub providers are enabled in the live realm. Both real
  provider sign-in pages load; simulated `access_denied` broker callbacks
  returned safe notices. Authorized callbacks and account linking were not
  tested.
- Disposable local Keycloak flows verified password login, registration,
  email verification, password recovery, TOTP enrollment/valid-code sign-in,
  recovery-code generation/sign-in, and invitation email delivery through
  Mailpit.
- The 48-case Chromium viewport/Axe/screenshot matrix passed for sign-in,
  registration, and recovery in light/dark themes at 320, 360, 390, 430, 768,
  1024, 1440, and 1920px.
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
  A regression test failed on that behavior. Transactions now use distinct
  state-keyed cookies scoped to `/api/auth/callback`; this also prevents the
  verifier cookie from being sent to Keycloak when both services use
  `localhost`.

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

Latest dashboard verification: lint and typecheck passed, and 64 Vitest tests
passed. The separate Python suite and infrastructure results are recorded
above.
