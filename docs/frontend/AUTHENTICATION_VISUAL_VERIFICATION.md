# Authentication Visual Verification

## Latest verified matrix

- Captured 48 screenshots: sign-in, registration, and recovery; light and dark
  themes; viewport widths 320, 360, 390, 430, 768, 1024, 1440, and 1920px.
- The Playwright matrix checked horizontal overflow and Axe accessibility
  violations at every viewport.
- Screenshots are persisted under
  [`docs/authentication/screenshots/`](../authentication/screenshots/).
- Local disposable-account browser coverage passed TOTP enrollment, valid-code
  sign-in, recovery-code generation, and recovery-code sign-in.
- Local registration, password login, email verification, password recovery,
  and Mailpit invitation delivery have also been exercised.
- Google and GitHub redirects reach their provider sign-in pages. Simulated
  Keycloak broker `access_denied` callbacks display safe notices; no real
  provider authorization, cancellation, or account-linking test was possible.
- Dashboard lint, typecheck, and Vitest passed: 64 tests.

## Infrastructure evidence

- PostgreSQL, Redis, and Qdrant are healthy in the Compose internal network.
  Their integration checks passed from a one-off API container on that network.
- MinIO remains unavailable: Quay returned 401 and the official Docker Hub
  image pull was denied. Its integration check is skipped until an approved
  image source is accessible.
- Host-side integration checks cannot reach services attached only to the
  Compose `internal` network; network isolation was preserved.

## Remaining verification

- Authorized Google/GitHub sign-in callbacks, real provider cancellation and
  account linking. Confirm the Google OAuth application's displayed branding.
- Production SMTP credentials and sender-domain authentication.
- MinIO authenticated object operations.
- WebKit-specific verification; required host libraries are unavailable.
