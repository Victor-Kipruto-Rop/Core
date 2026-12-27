# Authentication Completion Report

Status: **Locally implemented and verified; authorized external-provider and
production email checks remain blocked on external access/configuration**

## Current dashboard authentication layout

The unauthenticated home entry, `/auth/verify`, and `/auth/error` all use the
same single-column `AuthExperience`, centered horizontally and vertically.
The header spans the page with the logo at the left and theme toggle at the
right; the form is capped at 400px. Keycloak-hosted login, registration,
recovery and MFA pages also use one centered column and a full-width header
through their shared provider-owned theme. They remain outside
`apps/dashboard`.

Chromium and Firefox browser checks passed on all three dashboard routes at
320, 390, 768, 1024, 1440, and 1920px. They verified one computed grid column,
centered form, full-width header positioning, and no horizontal overflow.

## Implemented

- Shared Next.js authentication entry layout.
- Shared Keycloak authentication layout and templates.
- OIDC authorization-code sign-in and registration routes using PKCE/S256.
- Callback state, code, PKCE verifier, and nonce validation; RS256 ID-token
  signature, issuer, audience, required-claim, and expiry validation.
- Callback failure cleanup and same-origin return-path validation.
- Logout cookie cleanup.
- Registration, reset, update-password, verification, OTP, recovery-code and MFA-enrollment Keycloak states.
- Expired and error fallback templates.
- Theme synchronization and persistence.
- Reduced-motion-aware form and error feedback.
- Privacy and Terms destinations.
- Transparent access-token refresh at the backend proxy.
- An invitation acceptance page wired to token-preview and acceptance API
  endpoints. It requires the authenticated, verified identity to match the
  invited email and preserves the invitation through Keycloak sign-in or
  registration.
- Idempotent acceptance for an invitation already accepted by an active member,
  plus explicit handling for expired, revoked, mismatched, and unverified
  invitations.
- Two-factor verification redesigned with six accessible digit inputs, paste support, keyboard navigation, and a real Keycloak restart-account action.
- Updated registration/MFA copy and social-provider layout to match the supplied
  references without exposing unconfigured providers.
- Added Google/GitHub Keycloak identity-provider provisioning using OAuth
  credentials supplied through local environment variables. Login and
  registration templates show provider buttons only when enabled.
- Dashboard and Keycloak authentication pages use one centered column at every
  viewport; Keycloak credential pages remain provider-owned.
- Core realm display name and SMTP sender name in the checked-in realm export.
- Core-branded Keycloak email wrapper using inherited localized HTML and
  plain-text templates; the checked-in realm export selects `emailTheme=core`.
- Sign-in checkbox alignment and dark/light semantic colors, 30-day label,
  and standardized password placeholders.
- Centralized textbox styling across the shared Keycloak templates and
  dashboard workspace/demo onboarding: 48px desktop/50px mobile heights,
  8px radii, internal independent password visibility controls,
  password-policy helper text, and theme-aware autofill states.
- Workspace settings now create, list, and revoke real invitations. The API
  sends branded SMTP/Mailpit invitation email with a tokenized acceptance URL
  and reports email delivery status without logging credentials or tokens.
- Live password login, profile provisioning, workspace creation, logout,
  email verification, and password recovery are verified against disposable
  Keycloak accounts. TOTP enrollment QR rendering is fixed and live setup URIs
  decode correctly.

## Verification and remaining blockers

Verified locally:

- Disposable Keycloak browser tests passed TOTP enrollment, valid TOTP-code
  sign-in, recovery-code generation, and recovery-code sign-in.
- Disposable registration, live password login, email verification, password
  recovery, invitation delivery through Mailpit, and invitation acceptance
  have local end-to-end coverage.
- Google and GitHub providers are enabled; both redirect to their real
  provider sign-in pages. Provider error callbacks were simulated through
  Keycloak broker state and returned safe notices; these are not real
  provider-cancellation tests.
- All 48 authentication screenshots and viewport/overflow/Axe checks passed
  at 320, 360, 390, 430, 768, 1024, 1440, and 1920px in light and dark themes.
- Dashboard lint, typecheck, and 64 Vitest tests passed.
- PostgreSQL, Redis, and Qdrant integration tests passed from an API test
  container on the isolated Compose network; MinIO was unavailable.

Still blocked:

- Authorized Google/GitHub account sign-in callbacks, real provider
  cancellation/outage behavior, and account linking. The Google sign-in page
  displayed branding that must be confirmed as the intended OAuth app.
- Production SMTP credentials and sender-domain authentication. Local
  Mailpit invitation delivery is verified.
- MinIO integration: the configured Quay image returned 401 and the official
  Docker Hub image pull was denied.
- WebKit verification remains unavailable because host libraries
  `libavif16` and `libmanette-0.2-0` are missing.

The browser evidence and current limitations are recorded in
[AUTHENTICATION_VISUAL_VERIFICATION.md](./AUTHENTICATION_VISUAL_VERIFICATION.md).
