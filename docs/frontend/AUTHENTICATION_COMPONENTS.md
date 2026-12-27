# Authentication Components

## Dashboard

- `AuthExperience`: 401 sign-in entry and borderless single-column layout.
- `DataNetwork`: retained illustration component, no longer rendered in authentication.
- `ThemeSelector`: synchronized system/dark/light control.
- `WorkspaceCreateForm`: actual workspace creation behavior.

## Keycloak

Keycloak-hosted credential and MFA pages are separate provider-owned pages and
are not rendered inside `apps/dashboard`.

Shared layout: `template.ftl`.

Provider-owned pages:

- `login.ftl`
- `register.ftl`
- `login-reset-password.ftl`
- `login-update-password.ftl`
- `login-verify-email.ftl`
- `login-otp.ftl`
- `login-config-totp.ftl`
- `login-recovery-authn-code-config.ftl`
- `login-recovery-authn-code-input.ftl`
- `select-authenticator.ftl`
- `login-page-expired.ftl`
- `error.ftl`
- `info.ftl`
- `components/core-social-providers.ftl`

These templates preserve Keycloak form actions, hidden fields, authentication session state and provider-generated validation. Credentials are never collected or forwarded by Next.js.

The shared Keycloak email theme wraps inherited verification, password recovery, and other provider email templates in Core branding. Plain-text bodies and secure action links remain Keycloak-generated.
