# Dashboard runbook

## Start the application

Follow the repository [local development runbook](local-development.md), or
run the dashboard independently with `pnpm --filter @platform/dashboard dev`.
The default dashboard address is `http://localhost:3000`; use the port and
server-side API origin configured by the environment.

## Validate dashboard changes

Run dashboard lint, TypeScript, unit and browser tests as listed in the
[frontend testing guide](../frontend/testing.md). Playwright's API routes
provide deterministic test fixtures; they do not represent live platform
state.

## Sign-in callback rejected

If Keycloak returns `Invalid parameter: redirect_uri`, inspect the redirect
URI registered on the running dashboard client. The checked-in realm
configuration does not update a realm that has already been imported.
Update/re-import only a disposable development realm, then retry with the
exact dashboard origin and `/api/auth/callback` path. Never weaken production
redirect validation to resolve a local setup issue.

## Data or access problems

Confirm the API health/readiness endpoints and signed-in identity before
debugging resource views. The dashboard hides navigation based on permissions,
but the API is authoritative. A 403 must not be bypassed by editing client
state or changing the workspace URL. Use request correlation IDs to connect a
sanitized browser error to server logs; do not capture cookies or tokens.

See [service health](service-health.md), [troubleshooting](troubleshooting.md)
and [frontend architecture](../frontend/architecture.md).
