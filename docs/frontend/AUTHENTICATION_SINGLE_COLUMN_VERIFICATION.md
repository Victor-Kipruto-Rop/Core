# Authentication single-column verification — 2026-12-27

Scope: Next.js entry, verification and error screens; the 13 checked-in
Keycloak page templates import the shared registration layout. This is a
visual-only follow-up to pilot candidate
`9616ba5cc89374a9e39ff8903a0ea8d4d3392b2e`. Provider validation and
authentication actions, OIDC, credential handling, email and MFA policy are
unchanged. The dark/light/system selection remains available.

## Local evidence

- Locked pnpm 10.27.0 installation; dashboard lint and type check passed.
- Vitest: 244 passed, 2 infrastructure-gated session inventory skips.
- Next.js optimized production build passed.
- Local browser: Chromium 158 (temporary test runner) exercised a disposable
  Keycloak 26.3.5 development H2 realm with the actual updated theme and
  synthetic accounts only. No external email/provider calls. The first run
  covered login, registration, password reset request, password update,
  authenticator enrollment and challenge, invalid-action provider error and
  email verification. Four widths (320, 390, 768, 1440) and two themes gave
  64 passing layout checks; axe on the auth content passed.
- Separate local run exercised the real theme toggle on login, registration,
  recovery-code setup, authenticator selection and recovery-code entry.
  40 layout checks passed and axe passed; recovery codes and TOTP secrets
  were neither captured nor logged. The configured local recovery action
  and MFA alternatives were used in the disposable realm.
- The built dashboard ran locally: verification and two error paths passed
  layout checks at 320, 390, 768 and 1440 (12 checks).
- Checked-in browser tests now assert a bounded, horizontally centered,
  transparent, borderless form, no decorative aside or motion button and no
  horizontal overflow. Existing provider field, focus, security and access
  assertions remain. The same theme applies to generic info and expired
  pages; those specific provider states were not reached in this visual run.

## Limits

The local Keycloak realm used a test-only SMTP sink and stock database, not
the release Docker topology or the custom password-recovery provider (the
local JRE lacks javac). This is not a full login-to-dashboard or production
identity test, full password-reset/MFA security regression test, or actual
Google/GitHub callback. It does not replace the required Docker fixture,
image-scan, hosted CI or authenticated staging gates. No main or live environment deployment occurred during the test. The auth
draft was later merged into release candidate #55 at
`6fb690a4a4fd797bfbb2349686b1a68db0551e09` with the same tested tree;
full release checks on that revision remain open.

Subsequent screenshot capture reached the real provider information and
expired-session templates in a disposable realm. All 13 themed page templates
were captured, including the manual enrollment variant. This remains visual
acceptance rather than end-to-end production identity verification.
