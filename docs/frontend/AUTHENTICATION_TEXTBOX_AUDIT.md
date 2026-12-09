# Authentication textbox audit — 2026-12-08

Status: **IN_PROGRESS**. Local disposable-account auth and the responsive
matrix pass; external-provider and password-manager verification remain open.

## Latest verification update

Disposable local Keycloak tests passed registration, TOTP enrollment and
valid-code sign-in, recovery-code generation and sign-in, email verification,
and password recovery. The 48-case sign-in/registration/recovery viewport,
overflow, and Axe matrix passed at 320, 360, 390, 430, 768, 1024, 1440, and
1920px in light and dark themes. Dashboard lint, typecheck, and 64 Vitest
tests passed.

The earlier audit results below are retained as historical evidence. The live
realm is now synchronized with the checked-in password policy.

## Scope and implementation

- Keycloak owns credential forms. The existing `field.ftl` macros, provider
  form actions, and password-visibility script remain in use. The Core theme
  styles their shared PatternFly wrappers as 48px, 8px-radius fields with one
  border, unified hover/focus/error states, and 50px mobile controls.
- Password inputs now fill the outer wrapper. Their 44px visibility buttons
  are positioned inside its right edge. Keycloak's decorative button pseudo
  element is removed; keyboard focus remains visible inside the field.
- Sign-in, registration, password recovery/update, TOTP setup, and recovery
  code and known profile placeholders are assigned according to input names
  and forms. OTP cells remain empty. The registration form now displays the
  provider-generated confirm-password field and requires the user to enter it;
  its two visibility buttons act independently. The form no longer copies the
  password into the confirm field.
- The Next.js workspace creation form uses the same semantic input colors and
  shared `form-field` rules. Its existing labels, API mutation, validation,
  and toast behavior remain in place. Invitation acceptance has no textbox.

## Browser evidence

Run from `apps/dashboard` with the local dashboard and Keycloak running:

```bash
CORE_KEYCLOAK_E2E_URL='http://localhost:3001/api/auth/login?returnTo=%2F' pnpm exec playwright test tests/e2e/keycloak-login.spec.ts tests/e2e/keycloak-callback.spec.ts --config playwright.keycloak.config.ts --output /tmp/core-auth-playwright-results
```

The live suite passed 4 tests, with the credential-dependent callback test
skipped. It checked login, invalid password recovery, registration, recovery,
and workspace creation fields; password visibility and independent toggles;
registration mismatch rejection; placeholders; control geometry; theme
persistence; and overflow at 320–1920px on login and 320–1538px on
registration. Axe reported no WCAG 2/2.1/2.2 A/AA violations in the tested
login and registration form regions. The complete page and assistive
technology behavior were not certified by this scan.

Screenshots:

- `docs/frontend/screenshots/core-keycloak-login-dark.png`
- `docs/frontend/screenshots/core-keycloak-login-light-mobile.png`
- `docs/frontend/screenshots/core-keycloak-registration-dark.png`
- `docs/frontend/screenshots/core-keycloak-registration-mobile.png`
- `docs/frontend/screenshots/core-keycloak-recovery-dark.png`
- `docs/frontend/screenshots/core-workspace-fields-dark.png`

## Remaining verification

Authorized Google/GitHub callbacks, provider linking, real cancellation/error,
and password-manager behavior in a dedicated browser profile remain
unverified. The Google sign-in page's displayed app branding needs
confirmation. WebKit-specific checks remain blocked by missing host libraries.

The latest dashboard lint, typecheck, and Vitest checks passed. The historical
optimized-build attempt stopped during webpack compilation without a
module-level diagnostic; a production build was not rerun in this verification.
