# Phase 03 Completion Report

## 2026-12-16 login-risk, immediate logout, and clean-image follow-up

The Keycloak event listener now sends advisory alerts for an unfamiliar
browser-header signature, a changed mapped country, implausible travel between
GeoIP city centers, and several recent failed attempts. It retains the
changed-address signal. A disposable Chromium account passed all four new
signal checks using a public dummy City MMDB and local Mailpit; the test
removed the account and client. A maintained real City MMDB is still required
for production geographic coverage.

Direct API logout now records a short-lived, hashed subject cutoff in Redis
before ending Keycloak sessions. Every bearer-authenticated API request checks
the cutoff and fails closed if Redis is unavailable. FastAPI also limits the
accepted JWT lifetime to the configured realm policy. The live test confirmed
that an access token returned 200 before logout and 401 immediately afterward,
and that Keycloak rejected its old refresh token. Focused Python tests passed
16/16. The clean API Docker image built successfully and was activated locally;
API and Keycloak health checks passed. Production deployment acceptance remains
open: the owner confirmed that no production deployment exists yet.
The broader Python suite passed 697 tests with 24 infrastructure or opt-in
skips; no authentication test was skipped. Dashboard typecheck, lint, Prettier,
and 212 unit tests passed, as did full Ruff and Pyright and Compose
configuration checks.

## 2026-12-16 expired-action and restart-cookie acceptance

The three-case Chromium suite passed against live local Keycloak, Mailpit,
and the dashboard. One-second verification and password action links expired
and displayed recovery guidance. A fresh verification link in another tab
verified the user, and the first tab completed a fresh sign-in to the dashboard.
The password case obtained a usable new reset form. Clearing Keycloak cookies
after an invalid sign-in reproduced the expired-session page; its restart link
returned to a fresh login. The disposable users were removed.

The Core theme now has a configured dashboard return URL for expired links with
no client context. Keycloak's dashboard client base URL and the ignored local
`DASHBOARD_PUBLIC_URL` were corrected from port 3001 to the running port 3000.
The checked-in `.env.example` and Compose defaults match. P03-04 is complete
locally; external OAuth account callbacks and production email remain open.

## 2026-12-16 security alerts and deletion-session acceptance

The local Chromium password-recovery flow delivered a password-change security
email; the TOTP enrollment flow delivered the MFA-change email. A disposable
test client performed three password sign-ins through Keycloak with two
forwarded source addresses. The second address triggered one changed-network
email, and repeating it triggered none. A disposable account-deletion browser
flow completed through Core's worker; a refresh token issued before the
Keycloak identity was deleted was rejected afterward. The tests removed their
users and clients. P03-16 is complete locally. Production sender-domain
delivery and authorized Google/GitHub callback acceptance remain open.

Verification on 2026-12-16: expired-action Chromium acceptance 3/3, MFA
Chromium acceptance 1/1, changed-network alert acceptance 1/1, and
registration-to-worker deletion acceptance 1/1 passed. Focused Keycloak
configuration tests passed 15/15. Prettier, dashboard lint and typecheck,
Compose configuration, and `git diff --check` passed. API and Keycloak health
checks passed; dashboard returned HTTP 200. Admin API inventory found no
remaining disposable test users or clients from these runs.

## 2026-12-15 logout and recovery acceptance follow-up

`POST /api/v1/auth/logout` now requires a user principal and makes a Keycloak
Admin API user-logout request through the backend service client. It returns
success only when Keycloak confirms revocation and reports a 503 on provider
failure. The local service client returned 204 for a disposable identity.
At this point, direct API clients had to discard their bearer token after
logout. The 2026-12-16 Redis cutoff above closes that acceptance gap.
The updated local API container is healthy, and a disposable identity called
the live API logout endpoint; Keycloak rejected that identity's old refresh
token. The test user and client were removed. The local API image used a source
layer over the previously pinned image because the standard Dockerfile build
stalled at the Debian package mirror during `apt-get update`. A clean image
build was unverified in this follow-up; the 2026-12-16 clean build above passed.
The Chromium password-recovery acceptance passed 1/1 after switching its
session setup to a disposable local test client; the production dashboard client
still has password grants disabled. The test confirmed the security notification
in Mailpit, audit storage, reset-token rejection after use, and rejection of old
online and offline refresh tokens. The local user and test client were removed.
Fourteen focused Python tests, Ruff, Pyright, and dashboard typecheck passed.
The route-policy test covers the authenticated/public boundary and every
workspace-ID route's permission gate. Production SMTP and a complete authorized
Google/GitHub callback matrix remain open.

The broader Python suite passed 664 tests with 25 infrastructure-dependent
skips; the dashboard unit suite passed 193 tests across 45 files. Dashboard
lint and typecheck passed after correcting the invitation revoke button's
out-of-scope accessibility label. Compose configuration validation passed.
The corrected dashboard production image built successfully and the container
was recreated with persistent volumes preserved. The dashboard and API returned
HTTP 200; the API reported healthy. The dashboard's session revoke control now
has a session-specific accessible label, and invitation revoke labels identify
the invitation's email address.

The workspace route layout now checks the server-side Redis session before
rendering protected workspace content. Seven focused tests cover valid, missing,
revoked, and unavailable sessions plus environment selection. The affected
dashboard authentication tests passed 75/75 and dashboard typecheck passed.
This closes the client-only page-gate gap; external OAuth and production-email
acceptance remain separate Phase 03 blockers.

The suspended-workspace lifecycle, status, and deletion routes now use
explicit permission dependencies while retaining lifecycle context and
owner-only mutation checks. The route-policy and identity-focused Python
selection passed 45/45. Dashboard lint and changed-file formatting checks also
passed. The full dashboard suite reported 197 passing tests and four unrelated
storage-page test failures caused by an unmounted Next.js App Router; those
four reproduce when that test file runs alone.

## 2026-12-15 account lifecycle and session hardening

Keycloak realm configuration now requires refresh-token rotation with zero
refresh-token reuse, stores login/registration/email-verification/password/MFA
audit events for seven days, and registers the security-notification listener.
Verified users are emailed for password/MFA changes and successful sign-ins
from a different source IP. The signal is limited to source-IP change
detection; it is not device or geographic anomaly detection.

Core account deletion requires typed `DELETE` confirmation, rejects active
workspace owners until ownership is transferred, anonymizes the user profile,
removes active memberships, and records an audit entry in each affected
workspace. Protected API requests reject the tombstoned identity immediately.
All Core dashboard sessions are logically revoked by a subject-hashed Redis
generation marker, and the current browser is sent through Keycloak logout.
Session payloads are lazily deleted on read or expiry. A durable worker deletes
the upstream Keycloak user using a configured service account, treats
already-absent users as success, and retries failures with bounded backoff.
A direct disposable Keycloak Admin API deletion passed locally; the queued
API-to-worker flow also passed in a disposable local Chromium account-deletion
acceptance. Provider-session invalidation after deletion remains unverified.
Account security settings now list active Core sessions and support selective
or all-session revocation. The inventory returns a non-bearer record ID, session
creation/refresh timestamps, and a bounded user-agent label; token values and
cookie identifiers are never returned.

Verification:

- `uv run pytest --no-cov apps/api/tests/test_auth.py tests/unit/test_keycloak_auth_config.py tests/unit/test_keycloak_mfa_recovery.py tests/unit/test_keycloak_identity_providers.py tests/unit/test_identity_deletion.py tests/unit/test_keycloak_identity_deletion_config.py`: 30 passed.
- Focused dashboard OIDC/account/refresh/session tests: 38 passed.
- Dashboard typecheck, ESLint, Prettier, changed-file Ruff lint/format, Pyright,
  migration-head and `docker compose config --quiet` checks passed.
- Docker built the Keycloak image with the new event listener and completed
  Quarkus augmentation. Live SMTP/browser acceptance remains outstanding.

## 2026-12-09 Redis-backed OIDC sessions and identity provisioning

The browser OIDC transaction is now kept in Redis and consumed atomically with
`GETDEL`; the PKCE verifier and nonce are not stored in browser cookies. After
the authorization-code exchange and ID-token validation, the callback calls
FastAPI identity provisioning before it creates a dashboard session. FastAPI
validates the access token, synchronizes the identity, and returns active
workspace memberships with their roles and permissions. Access and refresh
tokens stay in Redis behind a SHA-256-keyed opaque session identifier; the
browser receives only the `HttpOnly` session cookie. Compose attaches the
dashboard and Redis to the dedicated internal `auth_sessions` network. Refresh,
logout, and the dashboard API proxy use the server-side session.

Verification on 2026-12-09:

- Dashboard tests passed 111/111, including OIDC callback, provisioning
  failure, transaction replay, session storage, refresh, logout, and API proxy
  cases. Focused OIDC/session/proxy tests passed 44/44.
- The full Python suite passed 407 tests, with 8 infrastructure-dependent
  skips, and coverage reached 70.69%, above the 70% gate.
- Dashboard lint, typecheck, and production build passed. Pyright, focused Ruff
  lint/format, and `docker compose config --quiet` passed. The Docker API and
  dashboard images built successfully.
- Redis-backed transaction consume-once and session create/read/update/delete
  behavior was exercised against a disposable Redis service. No persistent
  volumes were changed.
- The production-built dashboard login route was also run on an isolated
  internal Docker network with disposable Redis. It returned the Keycloak
  redirect, stored a single-use PKCE transaction with a ten-minute TTL, and
  issued no browser cookies. The smoke-test containers/network were removed;
  active services and persistent volumes were left untouched.
- The eight Python skips remain infrastructure-dependent. Google
  duplicate-email linking has separate authorized-account acceptance under
  P03-09; the authorized GitHub callback, production SMTP, and production
  deployment acceptance remain open in the tracker.

## 2026-12-09 invitation email-link acceptance and role authority

The focused Chromium email-link browser suite passed 7/7 with deterministic
API fixtures. It covers token removal from the visible URL, review of the
workspace and assigned role, acceptance by the matching verified identity,
authorized workspace dashboard entry, sign-in/registration continuation,
account switching, invalid/expired/revoked link states, Axe checks, and
mobile-width overflow.

The API now also prevents administrators from granting the owner role either
through invitations or membership updates. Focused invitation, onboarding, and
membership lifecycle tests passed 36/36. The dashboard unit suite passed
100/100; lint, typecheck, and production build passed. Pyright, focused Ruff
lint/format, and Prettier passed. The full Python suite passed 405 tests, with
8 infrastructure-dependent skips and 70.60% coverage. The skipped tests
require unavailable local PostgreSQL, MySQL, MongoDB, Redis, MinIO, or Qdrant.
These browser fixtures verify the dashboard interaction, not production
identity providers or SMTP.

## 2026-12-09 WebKit and OIDC follow-up

The rebuilt local dashboard passed the full WebKit browser suite twice, including the final
refreshed image: 23 passed, 7 intentionally skipped each time. The local disposable-account TOTP
and recovery-code flow passed end to end in WebKit.
A production-built image on the explicitly configured local HTTP development origin had been
dropping its OIDC transaction cookie in WebKit; cookie security now follows the validated origin.
HTTPS and nonlocal HTTP origins retain Secure cookies. The targeted OIDC unit suite and the 75-test
dashboard unit suite passed. At that verification point no authorized provider
callback had been exercised; the later Google duplicate-email linking
acceptance is recorded under P03-09 in the tracker. Authorized GitHub callback,
sender-domain, and expired-action recovery gaps remain open.

## 2026-12-09 password-recovery acceptance

The focused Chromium browser acceptance passed 1/1 against the local Keycloak realm, Mailpit, and
the Compose dashboard. It verifies the generic unknown-account response, the three-email
per-account limit, the generated reset token's exact 900-second lifetime, invalid and replayed
links, password-policy and mismatch feedback, password-update audit storage, online and offline
refresh-token revocation, and sign-in with the new password. The test's `finally` cleanup also
completed successfully and deleted its disposable account.

The exact command was:

```sh
CORE_E2E_PORT=3000 CORE_E2E_EXTERNAL_SERVER=1 \
CORE_KEYCLOAK_E2E_URL=http://localhost:3000/api/auth/login \
pnpm --dir apps/dashboard exec playwright test \
  tests/e2e/keycloak-password-recovery.spec.ts \
  --config playwright.config.ts --project=chromium
```

This is local acceptance only. Production SMTP/sender authentication and the historical
expired-action/`KC_RESTART` and multi-tab recovery scenarios remain open.

The same recovery acceptance was attempted in WebKit but could not start: the installed
Playwright MiniBrowser exits because the host is missing `libavif.so.16`. No WebKit recovery
result is claimed.

## 2026-12-09 authentication failure recovery classification

The Keycloak theme no longer assumes every invalid action link is for password
reset. Generic recovery guidance explains how to restart email verification
or request another password-reset link. Dashboard `invalid_transaction`
guidance matches the callback behavior observed for invalid links, while
restricted account provisioning maps to an account support message.
Verification resend remains in Keycloak's existing action flow; no public
resend endpoint was introduced.

Verification:

- The 125-test dashboard Vitest suite passed. Dashboard lint and typecheck
  passed, the production dashboard build completed, and
  `docker compose config --quiet` passed.
- Three focused Chromium browser tests passed: invalid-password retry,
  registration verification-email resend with the second message confirmed in
  Mailpit, and password recovery including invalid and replayed links.
- Actual expired-token timeout behavior and the historical `KC_RESTART`
  cookie-loss, multi-tab, and successful post-recovery dashboard-entry paths
  remain open. No authorized external-provider failure/recovery test is
  claimed.

## 2026-12-09 GitHub broker local acceptance

The live Keycloak GitHub broker was verified without exposing provider
credentials. The local realm reports GitHub enabled, with `read:user
user:email` scope, `trustEmail=false`, and provider-token storage disabled.
Chromium followed the live OAuth authorization redirect and verified its
Keycloak broker callback URI. A simulated `access_denied` result returned to
Keycloak's sign-in page with an accessible GitHub-specific notice and did not
create a dashboard session.

The focused broker browser test passed 1/1, and the five provider utility
unit tests passed with `uv run pytest --no-cov`. This is not a successful
authorized GitHub callback: GitHub account sign-in, linking, duplicate-email
behavior, and actual user-authorized cancellation remain open because no
authorized disposable GitHub test account is available.

## 2026-12-09 MFA enrollment and audit follow-up

The focused Chromium MFA acceptance passed 1/1 against local Keycloak and the Compose dashboard.
It verifies both the no-enrollment path and a user with `CONFIGURE_TOTP` and
`CONFIGURE_RECOVERY_AUTHN_CODES` required actions. An invalid setup code stays on the enrollment
form, marks the field invalid, and exposes the associated inline error; a valid code activates
TOTP. Axe passed on the invalid-code state after correcting dark-mode error-text contrast.
Recovery-code setup cannot complete until the user acknowledges the instructions. The
test confirms Keycloak persists an `UPDATE_TOTP` event for the enrolled user without including
the TOTP secret or recovery code, then signs in with both TOTP and a recovery code. Both
disposable users are removed in teardown.

`configure_recovery_codes.py` now enables the `UPDATE_TOTP` realm event idempotently; the checked-in
realm enables the same event. Enrollment remains per-user: Keycloak required actions decide who
must enroll, rather than imposing MFA on every account.

## 2026-12-09 MFA challenge and lost-factor recovery

The focused Chromium MFA acceptance passed 1/1 against the local Keycloak and
dashboard. In addition to enrollment, it verifies an invalid TOTP challenge
with associated accessible feedback and retry, invalid and already-consumed
recovery-code errors, replacement TOTP/recovery-code enrollment, and successful
sign-in with both replacement factors. Axe passed on both invalid-code states.
An authorized recovery also revoked an active Keycloak session; the acceptance
verified that the dashboard refresh endpoint returned 401 after the operation.

`recover_lost_mfa.py` implements the operator-led path for users who lose both
factors. It requires an exact username, enabled account with verified email,
operator credentials, a case reference, and explicit independent-identity and
recovery-approval confirmations. It logs the user out, removes only Keycloak
OTP/recovery-code credentials, clears brute-force state, and requires both MFA
enrollment actions. Existing passwords and other credentials are preserved.
The realm now stores Keycloak admin events with event details disabled; test
evidence confirms the account mutation event contains neither TOTP nor recovery
secrets. The command emits a structured case record. It is an operations
mechanism, not a public self-service bypass; production operators must follow
their approved identity-verification process.

The Keycloak challenge theme accepts paste of a full authenticator code and
associates invalid TOTP/recovery errors with their inputs. Keycloak brute-force
protection remains authoritative for challenge retry limits.

The expanded scenario could not be launched in WebKit because the host is
missing `libavif.so.16`; the complete updated acceptance passed in Chromium.

## Workspace invitation acceptance and membership onboarding

The authenticated entry flow now lists pending invitations only for the
matching, verified application identity. The API accepts by invitation ID
without exposing raw email-link tokens and revalidates identity, expiration,
workspace status, role scope, and membership state before creating or
reactivating a membership. The original email-token acceptance path remains
available and now shares these validation requirements. Both paths record an
invitation acceptance audit event.

New workspace owners and invited members receive per-membership onboarding
state. Completion is idempotent and audited; the migration backfills existing
memberships as complete so existing users retain their current entry behavior.
See [ADR-028](../architecture/decisions/ADR-028-workspace-entry-invitations-and-onboarding.md)
and [flow 23](../../flowcharts/23-phase03-workspace-entry-and-invitations.md),
plus the dedicated email-link [flow 25](../../flowcharts/25-phase03-invitation-acceptance.md).

Email-link acceptance previews safe workspace/role details and removes the raw
token from the browser address before continuing. Sign-in and registration
preserve the invitation through the OIDC return path; acceptance requires the
active verified invited identity. The API locks and revalidates the invitation,
workspace, role, and membership before committing membership
creation/reactivation, token consumption, and the audit event together.
Administrators cannot grant owner-only privileges through invitations or
membership updates. Failed email delivery is reported, and a resend rotates
the invitation token.

Verification on 2026-12-09:

- The focused invitation, onboarding, and workspace-access API tests passed
  (36 tests including role-assignment guards); acceptance assertions
  cover the audit event and token-free audit metadata.
- The 7-test Chromium email-link browser suite verifies signed-in acceptance
  through authorized workspace entry, identity matching, sign-in/registration
  return URLs, already-accepted and invalid/expired/revoked link states,
  accessibility, and mobile overflow. API responses are deterministic fixtures.
- The full Python suite passed 405 tests, with 8 infrastructure-dependent
  skips and 70.60% coverage; dashboard unit tests passed 100/100, and
  dashboard lint/typecheck/build, Pyright, Ruff, and Prettier passed.
- Existing live local Mailpit invitation-delivery acceptance remains valid;
  this does not claim production SMTP or sender-domain verification.
- The production schema migration was applied online to local Compose
  PostgreSQL; revision `c1d2e3f4a5b6` backfilled all 7 existing memberships.

## Current reconciliation: 2026-12-08

The MinIO, orchestration-failure, and coverage results below are historical
snapshots. Local MinIO now passes an authenticated Compose object test, and the
current full in-network Python suite passes 197 tests. Its 70% coverage gate
remains open at 56.08%. Authorized Google/GitHub callbacks, account linking,
production email, and the expired-flow recovery proof remain open. See the
[remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

## 2026-12-08 external integration and coverage follow-up: IN_PROGRESS

- The repository's strict Compose integration command (`make test-integration`)
  passed PostgreSQL, Redis, and Qdrant from an isolated one-off API container.
  MinIO could not resolve because its service is absent. The test previously
  skipped MinIO even with `REQUIRE_INFRASTRUCTURE=1`; that loophole was removed,
  so the strict command now fails honestly: 3 passed, 1 failed.
- The configured upstream MinIO image remains inaccessible. A read-only
  assessment of an accessible, release-and-digest-pinned Silo image is in
  [MINIO_IMAGE_ASSESSMENT.md](MINIO_IMAGE_ASSESSMENT.md). No image or volume was
  changed; alternative-vendor and licensing approval is pending.
- Five new public connector-interface tests for JSON, Excel, Parquet, and PDF
  passed. The latest full host Python run reached 55.91% versus the 70% gate:
  132 passed, 3 existing orchestration tests failed, and 4 host-infrastructure
  tests skipped. The orchestration code changed during verification; those
  failures require reconciliation with the concurrent editor. The coverage
  gate remains open and has not been lowered.
- The local `.env` has OAuth application credentials but no authorized external
  test-account access or production SMTP host, credentials, and sender domain.
  Live provider callbacks, cancellation/linking, Google app-brand confirmation,
  and production email/DNS delivery therefore remain unverified.
- Live disposable password sign-in returned `200`; refresh-token rotation
  returned `200`; and logout returned `204` against an active Keycloak session.

Earlier sections below are historical snapshots.

## 2026-12-08 supported recovery codes and registration follow-up: IN_PROGRESS

The local Keycloak image was pinned to 26.3.5 so recovery authentication codes
use a supported Keycloak feature. A private database backup was made before the
upgrade; no persistent volume was removed. An idempotent Admin API script
registers the built-in recovery action, copies the browser flow, and configures
OTP and recovery code as alternatives under the existing conditional MFA gate.
The recovery input template now uses Keycloak's actual `recoveryCodeInput`
field. A disposable browser account completed TOTP setup, recovery-code
generation, valid TOTP sign-in, and recovery-code sign-in (1/1 Chromium).
The Core recovery-code setup template replaces inherited markup that failed
dark-mode contrast checks. Copy and download actions were exercised in the
browser, and the disposable account was deleted afterward.

The registration page now shows one password field. Keycloak's server-side
registration validator still expects `password-confirm`, so the form supplies
the same value through a hidden field at submission. A real disposable-account
registration test passed (1/1 Chromium) and deleted the test account. The
registration layout/Axe browser check also passed (1/1 Chromium).

The final 48-case authentication viewport, overflow, Axe, and screenshot
matrix passed in six Chromium tests for sign-in, registration, and recovery at
320, 360, 390, 430, 768, 1024, 1440, and 1920px in light and dark themes.
Visual review of the 768px screenshot found an empty stacked decorative panel;
it is now hidden at 900px and below, and the full matrix passed again. The
MFA setup and challenge pages add another 64 passing viewport/Axe/screenshot
cases for the same widths and themes, for 112 saved screenshots total. Setup
keys, QR codes, and recovery codes are masked in those files. The OTP challenge
also gained an accessible label for the read-only username and spacing below
the code inputs. Screenshots are in `docs/authentication/screenshots/`.
Existing workspace settings provide invitation send/list/revoke controls, and
local Mailpit delivery is verified.

Google/GitHub providers are enabled locally. This historical snapshot preceded
the authorized Google duplicate-email linking acceptance recorded under
P03-09; the authorized GitHub callback and real provider cancellation/error
remain unverified. Production SMTP/domain settings remain external blockers.
PostgreSQL, Redis, and Qdrant are healthy in the Compose
internal network; their real integration tests passed from a one-off API
container. MinIO remains unavailable.

`uv run pytest --no-cov` passed with 122 tests and 4 host-infrastructure skips.
The default coverage-enabled run remains below its configured gate (55.26%
against 70%). Dashboard lint, typecheck, and 65 Vitest tests passed.

Earlier dated sections below are historical verification snapshots and do not
override this status.

## 2026-12-08 authentication icon presentation: IN_PROGRESS

Removed the icon tile fills and outlines from the Keycloak data network and
the dashboard auth entry. Decorative icons above error messages were removed
from both Keycloak and dashboard auth pages, with their heading spacing closed.
The central network hex remains outlined without a fill. Theme selection now
shows one centered moon, sun, or system icon in a transparent 44px control;
the password visibility glyph is centered in its existing 44px control.
Keyboard focus and the existing theme and password actions remain available.
The Keycloak stylesheet query was advanced to load the changed presentation.

Verification: dashboard lint, typecheck, and formatting passed; the dashboard
Vitest suite passed 52/52. The focused live Keycloak Chromium check passed 1/1,
verifying transparent icon slots, centered icon viewports, and usable form
controls.
The focused dashboard recovery Chromium check passed 1/1 for a heading-first
error layout without a decorative icon.
Successful sign-in and provider flows remain unverified, so Phase 03 remains
IN_PROGRESS.

## 2026-12-08 authentication textbox follow-up: IN_PROGRESS

Keycloak's shared input wrappers now use a consistent 48px desktop / 50px
mobile textbox system. Password visibility buttons sit inside the same border
on login, registration, and provider password-update fields. Registration now
shows a confirm-password field, requires independent entry, and rejects a
mismatch before submission. The dashboard workspace creation form uses matching
semantic input colors and shared field styling. See the
[`authentication textbox audit`](../frontend/AUTHENTICATION_TEXTBOX_AUDIT.md)
for coverage, screenshots, and exact remaining verification gaps.

The local browser suite passed 4 tests with one credential-dependent callback
test skipped, including form-scoped Axe checks;
dashboard lint, typecheck, formatting, and Keycloak JavaScript syntax checks
passed. Identity-provider unit tests passed 5/5. The broader dashboard Vitest
suite passed 47/47 after a concurrent OIDC transaction change was completed.
Successful password/provider authentication and required actions remain
unverified without a configured test account and OAuth clients.
The optimized dashboard build stopped during webpack compilation with no
module-level error in the emitted diagnostics; it remains an open quality gate.

## 2026-12-08 login UI follow-up: IN_PROGRESS

The Core Keycloak login and registration pages now filter social identity
providers in the FreeMarker template, before rendering. Only Keycloak-supplied
Google and GitHub broker links can appear. The approved login form's two-column
social layout remains conditional on those providers being configured. A live
Chromium check passed for password visibility, empty-form validation, links,
provider filtering, and theme persistence. A screenshot was captured at
`docs/frontend/screenshots/core-keycloak-login-dark.png`.

The local `.env` file is absent, and no Google/GitHub OAuth credentials or test
accounts were supplied. Therefore provider redirects/callbacks, successful
password login, MFA, verification, session creation, and workspace redirection
were not exercised. The persistent realm still displays the old realm title;
its settings must be reconciled with the checked-in realm export before final
acceptance. The user-requested completion lock remains **IN_PROGRESS**.

Verification evidence: local OIDC discovery and dashboard redirect returned
HTTP 200; the focused Playwright browser test passed (1/1); identity-provider
unit tests passed (5/5 with coverage gate disabled for this focused run);
`node --check` passed for the theme script; dashboard lint passed; all dashboard
Vitest tests passed (41/41). Dashboard
typecheck failed in pre-existing generated `.next*` route validator files,
which disagree about the workspace layout `params` type. No claim is made for
the unverified authentication paths.

## Executive summary

Phase 03 establishes identity integration, RBAC, workspace authorization,
invitations, API-key authentication, service identities, and encrypted
credential metadata. Local password login, registration, email verification,
password recovery, TOTP/recovery-code authentication, and invitation delivery
through Mailpit have been exercised with disposable accounts.

The phase is not fully complete: authorized Google/GitHub callbacks and
account-linking behavior, production email delivery, and MinIO integration
still need external access. Existing RBAC, tenant-isolation, TLS/KMS, and
membership-lifecycle gaps are tracked separately and are not claimed as
complete by this authentication verification.

## 2026-12-08 authorization hardening

The application now resolves API-key and service-account permissions explicitly.
API-key creation requires the caller to hold every requested scope, and service
account API keys cannot exceed the service account's delegated scopes. Disabled
users and suspended or removed memberships are rejected by the workspace context.

Member list, role update, suspend/restore, and removal endpoints are implemented
with active-owner safeguards, authorization-version increments, workspace scoping,
and audit records. PostgreSQL RLS is not yet enabled; the compensating isolation
boundary is FastAPI's centralized workspace context plus workspace-qualified
resource repositories/queries, covered by authorization and route-boundary tests.

Credential encryption now supports Fernet for development and an AWS KMS envelope
format for production. Production settings validate HTTPS endpoints, authenticated
STARTTLS SMTP, a production sender domain, strong API-key digest secrets, and
AWS KMS configuration. Live AWS credentials and external provider/SMTP accounts
remain deployment-owned.

## Repository changes

- Added `platform-auth` Python workspace package.
- Added OIDC discovery/JWKS access-token validation.
- Added RBAC roles and permission registry.
- Added workspace, API-key, invitation and service-account endpoints.
- Added encrypted credential creation and credential-version persistence.
- Added Keycloak realm import and dedicated Keycloak PostgreSQL database.
- Added Mailpit SMTP test infrastructure.
- Added Next.js login, registration, callback and logout routes.
- Added two Phase 03 ADRs and two security flowcharts.

## Database implementation

Migration revisions:

- `b0b0943e1154`: identity, RBAC and security entities.
- `6631fa01f80a`: association unique constraints.

Added tables:

- `roles`
- `permissions`
- `role_permissions`
- `workspace_invitations`
- `api_keys`
- `api_key_permissions`
- `service_accounts`
- `service_account_permissions`
- `credential_versions`

Extended `users` and `workspace_memberships` with issuer/subject, verification, disabled state, profile metadata, role reference and authorization version fields.

Alembic is at the Phase 03 head and the drift check reports no new operations.

## API implementation

Added identity endpoints:

- `GET /api/v1/auth/me`
- `GET /api/v1/auth/session`
- `POST /api/v1/auth/logout`
- `GET/PATCH /api/v1/users/me`

Added:

- workspace role and permission endpoints
- invitation list/create/revoke and accept
- API-key list/create/revoke
- service-account creation
- encrypted credential creation
- workspace-context and authenticated API-key dependencies

Production `/api/v1` routes require bearer or API-key authentication.

## Infrastructure implementation

- Keycloak 26.3.5: live, OIDC discovery passed.
- Keycloak PostgreSQL: dedicated volume and database started.
- Mailpit: live health and local invitation delivery verified.
- PostgreSQL, Redis, and Qdrant: Compose healthchecks healthy; their real
  integration tests pass from an API container on the isolated network.
- MinIO: unavailable; the configured Quay pull returned 401 and the official
  Docker Hub image pull was denied. No authenticated object operation ran.

## Security review

Implemented:

- OIDC discovery and RS256 JWKS validation
- issuer, audience, expiry, subject and clock-skew validation
- authorization-code PKCE browser flow
- HTTP-only session cookie handling
- centralized RBAC permission registry
- workspace membership context
- API key high-entropy generation and HMAC digest storage
- API key revocation and expiration checks
- credential Fernet encryption
- external secret references
- invitation token hashing and transaction-safe acceptance
- production mutating API protection
- Redis rate-limit primitive
- security audit/outbox foundations

Remaining:

- verify authorized Google/GitHub callbacks, real cancellation/error behavior,
  and account linking; confirm Google OAuth app branding
- configure production SMTP and sender-domain authentication
- restore access to an approved MinIO image and run authenticated object tests
- reproduce and verify the historical `KC_RESTART` cookie-loss scenario
- add complete RLS or a documented compensating isolation boundary
- implement full API-key/identity permission resolution for all existing routes
- complete membership lifecycle endpoints
- configure production TLS and external KMS

## Test results

| Check                                                | Result                                             |
| ---------------------------------------------------- | -------------------------------------------------- |
| `uv run pytest --no-cov`                             | 101 passed, 4 host-infrastructure skips            |
| `uv run pytest`                                      | Tests ran, but coverage gate failed: 53.30% vs 70% |
| Dashboard lint                                       | Passed                                             |
| Dashboard typecheck                                  | Passed                                             |
| Dashboard Vitest                                     | 64 passed                                          |
| In-network PostgreSQL/Redis/Qdrant integration tests | 3 passed                                           |
| In-network MinIO integration test                    | Skipped; no available service image                |
| Authentication screenshot/Axe/overflow matrix        | 48 cases passed                                    |
| Compose PostgreSQL/Redis/Qdrant health               | Healthy                                            |

## Verification evidence

- Keycloak realm import succeeded.
- OIDC discovery returned the `data-platform` issuer and JWKS URL.
- Mailpit API and SMTP UI health passed.
- Phase 03 migrations upgraded successfully.
- Migration association constraints applied.
- Permission and role seed operations succeeded.
- Disposable local Keycloak flows verified password login, registration,
  email verification, password recovery, TOTP, recovery codes, and invitation
  delivery through Mailpit.
- Google and GitHub sign-in pages load. Simulated broker `access_denied`
  callbacks returned safe notices; these do not substitute for real provider
  cancellation or successful federation tests.
- Compose healthchecks report PostgreSQL, Redis, and Qdrant healthy. Their
  network integration tests completed real query/PING/collection operations.
- The responsive authentication matrix captured 48 screenshots and passed
  Axe and overflow checks at all requested widths in both themes.

## Known limitations

- Real Google/GitHub callbacks, provider cancellation, account linking, and
  production SMTP are not verified.
- MinIO has no accessible approved image; its integration test remains skipped.
- Host-side integration checks cannot reach services on the isolated Compose
  network; the in-network test runner was used without weakening isolation.
- The default Python coverage gate is below threshold, although the full
  `--no-cov` test suite passes.

## Acceptance criteria

Local identity, MFA, invitation, and visual flows pass. Phase 03 remains
**IN_PROGRESS** pending authorized external provider tests, production email,
MinIO access, and broader authorization/isolation acceptance.

## Phase 04 readiness

The authentication foundation supports existing protected-route and workspace
flows. Do not represent external federation or production email as verified
until their live acceptance tests pass.

## 2026-12-15 account lifecycle follow-up

Self-service account deletion now queues upstream Keycloak identity removal
after Core anonymization and workspace access removal. A dedicated service
client is configured locally; a disposable Chromium account completed
registration, verification, security mail, dashboard deletion, and worker
removal. The Keycloak admin API confirmed the identity absent and the database
job is completed. Core session revocation, refresh locking, and token rotation
have dashboard tests. This does not close Phase 03: Google/GitHub callbacks
and linking still lack authorized provider test logins, and production SMTP
delivery is unverified. See [authentication audit](../authentication/AUTHENTICATION_AUDIT.md)
and [flow 81](../../flowcharts/81-account-deletion.md).
