# Phase 03 Completion Report

## Current reconciliation — 2026-12-08

The MinIO, orchestration-failure, and coverage results below are historical
snapshots. Local MinIO now passes an authenticated Compose object test, and the
current full in-network Python suite passes 197 tests. Its 70% coverage gate
remains open at 56.08%. Authorized Google/GitHub callbacks, account linking,
production email, and the expired-flow recovery proof remain open. See the
[remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

## 2026-12-08 external integration and coverage follow-up — IN_PROGRESS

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

## 2026-12-08 supported recovery codes and registration follow-up — IN_PROGRESS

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

Google/GitHub providers are enabled locally, but authorized-account callbacks,
real provider cancellation/error, and account linking remain unverified.
Production SMTP/domain settings and an approved accessible MinIO image remain
external blockers. PostgreSQL, Redis, and Qdrant are healthy in the Compose
internal network; their real integration tests passed from a one-off API
container. MinIO remains unavailable.

`uv run pytest --no-cov` passed with 122 tests and 4 host-infrastructure skips.
The default coverage-enabled run remains below its configured gate (55.26%
against 70%). Dashboard lint, typecheck, and 65 Vitest tests passed.

Earlier dated sections below are historical verification snapshots and do not
override this status.

## 2026-12-08 authentication icon presentation — IN_PROGRESS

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

## 2026-12-08 authentication textbox follow-up — IN_PROGRESS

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

## 2026-12-08 login UI follow-up — IN_PROGRESS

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

| Check | Result |
| --- | --- |
| `uv run pytest --no-cov` | 101 passed, 4 host-infrastructure skips |
| `uv run pytest` | Tests ran, but coverage gate failed: 53.30% vs 70% |
| Dashboard lint | Passed |
| Dashboard typecheck | Passed |
| Dashboard Vitest | 64 passed |
| In-network PostgreSQL/Redis/Qdrant integration tests | 3 passed |
| In-network MinIO integration test | Skipped; no available service image |
| Authentication screenshot/Axe/overflow matrix | 48 cases passed |
| Compose PostgreSQL/Redis/Qdrant health | Healthy |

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
