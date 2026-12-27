# Authentication Reference Audit

## Sources and scope

The latest input-system audit and live verification are recorded in
`docs/frontend/AUTHENTICATION_TEXTBOX_AUDIT.md`.

### Current dashboard authentication layout

The dashboard's unauthenticated home entry, `/auth/verify`, and `/auth/error`
all render `AuthExperience` in one centered column. This applies at desktop,
tablet, and mobile widths; no dashboard authentication route renders the
former architecture side panel. Keycloak-hosted login, registration, recovery,
and MFA pages are separate provider-owned pages, and their shared theme also
uses one centered column.

### Earlier 2026-12-08 login implementation snapshot

The approved sign-in screenshot is `screenshots/Screenshot From 2026-12-08 04-10-04.png`.
The live Keycloak screenshot is
`docs/frontend/screenshots/core-keycloak-login-dark.png`; a light mobile capture
is at `docs/frontend/screenshots/core-keycloak-login-light-mobile.png`. At this earlier snapshot, the realm had no configured Google or GitHub brokers,
so its live form omitted the social divider and buttons. The current realm is
now provisioned with both providers.
The login and registration templates now render only enabled Google/GitHub
brokers directly from Keycloak's provider list. Microsoft is excluded before
HTML reaches the browser. The social-provider buttons now stack in one column
when both providers exist. No provider is presented without a Keycloak broker
URL.

The browser test at `apps/dashboard/tests/e2e/keycloak-login.spec.ts` passed
against the local dashboard-to-Keycloak redirect. It checked the rendered form,
empty-submit validation, password visibility, recovery/registration destinations,
provider allowlist, theme persistence, and horizontal overflow from 320px to
1920px. It did not authenticate an account. Run it with
`CORE_KEYCLOAK_E2E_URL='http://localhost:3001/api/auth/login?returnTo=%2F' pnpm exec playwright test tests/e2e/keycloak-login.spec.ts --config playwright.keycloak.config.ts`
from `apps/dashboard` when the local dashboard and Keycloak are running.
The follow-up textbox redesign removed the password-control seam and now
places the visibility button entirely inside the field. See the newer audit
for registration, recovery, and workspace-onboarding coverage.
The earlier snapshot rendered `Sign in to data-platform`; the live realm has
since been synchronized to Core branding.

Audited the four supplied screenshots: sign-in, account registration, password
recovery, and MFA challenge. No separate runnable reference-code package was
present in the workspace; the existing Core Keycloak theme is the implementation
reference, and the screenshots are the visual authority.

Also inspected:

- The Next.js entry, auth routes, OIDC callback, and dashboard theme selector.
- The Keycloak 26.1.4 realm export and `keycloak.v2` Core login theme.
- The shared FreeMarker templates, styles, browser script, and SVG network.
- The real Keycloak-rendered sign-in and registration pages.

## Short design plan

| Area       | Approved implementation                                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Color      | Dark: `#09090b`, `#121214`, `#18181b`, `#27272a`, `#fafafa`; light: `#ffffff`, `#f4f4f5`, `#fafafa`, `#e4e4e7`, `#09090b`.                                |
| Type       | Inter, then the existing system sans-serif fallbacks; compact labels and a restrained 29–34px heading.                                                    |
| Layout     | Dashboard and Keycloak sign-in, registration and recovery use one centered column below a full-width header; the form is at most 400px wide.              |
| Principles | Keep the hexagonal Core identity and monochrome system; no credential proxy, mock providers, gradients, cards, or decorative motion beyond the reference. |

```text
┌──────────────────────── full-width auth page ──────────────────────┐
│ Core logo                                                   theme   │
│                                                                     │
│                         centered form                               │
│                          max-width 400px                            │
│                                                                     │
│ copyright                                                    legal  │
└─────────────────────────────────────────────────────────────────────┘
```

The dashboard's centered shell is a deliberate change from the earlier
split-screen reference and does not change the separate Keycloak provider
theme. The only contrast adjustment is dark muted text: the reference
`#71717a` is raised to `#8b8b94` because it falls short of 4.5:1 on the dark
background. Light mode retains `#71717a`.

## Architecture and implementation

- **Framework:** Next.js 15.5.7 / React 19.1.1 for the dashboard; Keycloak
  26.1.4 owns credential collection and required actions.
- **Dashboard hierarchy:** `AuthExperience` → `BrandWordmark` and
  `ThemeSelector`. Sign-in, verification, and recovery content share one
  centered column; the entry offers sign-in/registration links and never
  collects passwords. Invitation acceptance is a separate dashboard route and
  uses the authenticated API after Keycloak returns the user to the invite.
- **Keycloak hierarchy:** shared `template.ftl` wraps the provider-controlled
  login, registration, recovery, update-password, email verification, OTP,
  TOTP enrollment, recovery-code, expired-session, info, and error templates.
  Login and registration render configured identity providers through
  Keycloak's broker flow.
- **Styling:** shared CSS variables and PatternFly-compatible selectors in
  `core-auth.css`; no authentication card. The dashboard entry uses the
  existing global stylesheet.
- **Theme/state:** Keycloak form/session state remains provider-owned.
  `core-auth.js` persists `dark`, `light`, or `system` using the
  `core-theme` cookie and `core-auth-theme` local-storage key; the pre-paint
  script resolves the theme before display. No credentials or tokens are
  stored there.
- **Icons:** Keycloak's existing password control is retained. The dashboard
  uses `lucide-react` for authentication errors.
- **Notifications:** Keycloak messages render as accessible live notices;
  dashboard OIDC callback errors use the existing centralized `notify` helper.
- **Authentication:** authorization-code flow with PKCE/S256, state and
  HttpOnly cookies. The callback now also requires a signed RS256 ID token
  with matching issuer, audience, expiry, issued-at, subject, and nonce.

## Extracted design values and behavior

- **Dashboard auth layout:** one centered column at every viewport; the
  header spans the viewport, with viewport-safe padding on mobile.
- **Keycloak auth layout:** all templates share the same one-column shell;
  provider buttons and recovery codes also stack vertically.
- **Form:** `min(100%, 400px)`, centered horizontally and vertically, with
  centered text and no surrounding card. Main content has 56px vertical
  padding.
- **Background and surfaces:** page background is `#09090b` dark / `#ffffff`
  light. Surfaces are `#18181b` / `#fafafa`; borders are `#27272a` /
  `#e4e4e7`; input borders are `#3f3f46` / `#d4d4d8`.
- **Text:** primary `#fafafa` / `#09090b`; secondary `#a1a1aa` / `#52525b`;
  muted `#8b8b94` dark / `#71717a` light.
- **Controls:** input/button height 48px; password visibility target at least
  44px; control radius 7px. Labels are 13px, input text 14px, and the title
  uses `clamp(29px, 2.4vw, 34px)`, weight 640, line-height 1.16.
- **Positioning:** the full-width panel is a full-height flex column with
  `space-between`; the header and footer span its content width and are not
  fixed. Its default padding is `clamp(24px, 4vw, 40px)`.
- **Responsive:** the single-column shell stays centered at every breakpoint.
  At 900px, the panel uses the existing fluid side-padding and form vertical
  spacing; at 600px it fills the available width with safe-area padding and
  natural vertical scrolling. The page supports widths down to 320px.
- **Theme behavior:** dark is the default; system follows
  `prefers-color-scheme`; local storage and cookie persistence are separate
  from authentication state.
- **Motion:** dashboard auth content enters over 320ms with a 6px translate;
  notices enter over 220ms. Reduced motion disables auth-form and error-icon
  entrance animations.
- **Interactions:** password visibility is provider-controlled; registration
  adapts Keycloak profile fields to full name/work email and follows the realm
  password policy. OTP supports numeric entry, paste, and arrow/backspace
  navigation. Submission states prevent duplicate clicks and expose busy
  labels.

## Page and provider coverage

Keycloak templates cover sign-in, registration, password recovery/update,
verification instructions, OTP challenge, TOTP enrollment, recovery-code
challenge, expired authentication sessions, and provider error/info states.
The realm export enables registration, email verification, password reset,
brute-force protection, and the policy
`length(12) and digits(1) and lowerCase(1) and upperCase(1)`. Workspace creation
is a real authenticated dashboard form. Workspace invitations use the API's
token-only preview and acceptance endpoints; the dashboard preserves the
invitation through Keycloak sign-in/registration and requires the signed-in,
verified email to match the invite.

The checked-in realm export intentionally contains no provider secrets.
Google and GitHub are enabled in the live realm through the local provisioning
script, and both redirect to their real sign-in pages. Authorized callbacks,
account linking, and real provider cancellation remain unverified.
Workspace settings provide real invitation create/list/revoke controls, and
the API sends invitation email through local Mailpit. Production email delivery
is not configured or verified.

## Observed discrepancies and live-state limits

- The registration and MFA text initially differed from the screenshots; the
  shared Keycloak templates now use the approved copy. Social buttons remain
  conditional on operational Keycloak providers.
- The live realm was synchronized for Core branding, email theme, SMTP sender,
  password policy, and local dashboard callbacks. Local disposable-account
  tests verified password login, registration, email verification, password
  recovery, TOTP/recovery-code authentication, and logout.
- The Google sign-in page was reached without a callback mismatch in the latest
  check, but its displayed OAuth-app branding differed from Core and must be
  confirmed before an authorized callback test.
- The live dashboard callback test uses a disposable local account; provider
  callbacks still require authorized external accounts.
- Invitation delivery through Mailpit is locally verified. Production SMTP
  credentials and sender-domain authentication remain unavailable.

## Follow-up implementation notes

- The reference screenshots include an `MFA Preview` footer link and a
  Microsoft button. Neither is exposed by the production Keycloak theme:
  MFA remains provider-controlled, and only enabled Google/GitHub providers
  are rendered. Microsoft is not configured.
- The sign-in checkbox now aligns its 16px control to the center of the
  44px label row. Both the checkbox surface and label use the active theme's
  semantic colors. `Remember me for 30 days` is backed by the realm export's
  30-day remembered-session idle and maximum lifespans.
- The password field uses `Enter your password` as its placeholder. The field
  remains provider-owned and password-manager compatible.
- A `core` email theme wraps inherited Keycloak HTML email templates;
  Keycloak's default localized content, action URLs, and plain-text templates
  are retained. The live realm uses the Core email theme.
