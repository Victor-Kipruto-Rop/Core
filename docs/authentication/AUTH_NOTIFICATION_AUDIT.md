# Authentication Notification Audit

Status: **IN_PROGRESS — local auth notifications verified; external/production flows remain open**

Audit date: 2026-12-08

## Latest verification update

The local Keycloak flows now verify password login, registration, email
verification, password recovery, TOTP, recovery-code authentication, and
invitation delivery through Mailpit. The dashboard suite passes 64 tests.
Google/GitHub providers are enabled and reach their sign-in pages, but
authorized callbacks and real cancellation/linking remain unverified.
Production SMTP/domain delivery and MinIO remain blocked by external access.

The baseline findings and coverage matrix below describe the earlier audit
snapshot; they do not supersede this current verification.

## Scope and evidence

Reviewed the repository guidance, Phase 03 status, ADR-008, the OIDC flowchart,
the existing authentication audit, the dashboard notification helper and
Sonner provider, API error handling, authentication routes, workspace creation
and invitation operations, Keycloak login templates and message bundle, and
the FastAPI authentication/error boundaries.

The application uses Next.js 15/React 19, Sonner, Keycloak 26.3.5, and FastAPI.
Keycloak is the sole credential, registration, recovery, email verification,
MFA, and identity-broker workflow owner. There is no Next.js password form or
custom password API.

## Existing implementation

- One root-layout `GlobalToaster` uses Sonner; it is not mounted per page.
- `notify` already wraps success/error/warning/info/loading/promise/update/
  dismiss, sanitizes API errors for display, and supports deduplication.
- Sonner is configured for the top-right, resolved light/dark theme, a close
  button, and three visible notifications.
- The dashboard provides callback recovery pages and a session-expiry route.
  The callback validates OIDC state, nonce, issuer, audience, and ID-token
  signature before establishing session cookies.
- Keycloak's shared `template.ftl` renders provider messages as an accessible,
  dismissible notice on its authentication pages. The information, expiration,
  and error pages have persistent page content instead of relying on a toast.
- Workspace creation reports success only after the API mutation resolves.
  Invitation creation distinguishes the returned email-delivery state, and
  invitation revocation reports success after the API confirms it.
- The API returns correlation IDs, but `HTTPException` errors and
  `PlatformError` errors use different response shapes. The frontend maps most
  errors by HTTP status and does not display raw exception messages.

## Baseline findings (before implementation update)

1. The dashboard's `authRecovery=success` query parameter can be appended by a
   user and currently produces a success toast without a confirmed callback.
   The callback only adds it after successful token validation, but the
   consumer does not verify its provenance. Replace it with a short-lived,
   server-set, one-time flash cookie and consume it through a same-origin route.
2. The generic notification helper deduplicates all same-type/same-message
   events by default. This can suppress separate legitimate operations.
   Deduplication should require an explicit event/operation key.
3. There is no typed authentication event registry or `authNotify.emit`
   boundary. Authentication messages are hard-coded at call sites.
4. `errorMessage` treats every HTTP 401 as an expired session even though the
   API client only initiates session recovery for a subset of endpoint
   contexts. Unknown 401 errors must not be described as session expiry.
5. Workspace creation shows both a toast and persistent inline error on
   failure. The persistent form error is sufficient and avoids duplication.
6. API normalization does not map stable backend error codes. FastAPI's
   generic `HTTPException` handler emits a generic code/message pair, while
   `PlatformError` uses a nested error envelope. Correlation headers are
   available to the frontend.
7. Keycloak has one global provider-message renderer rather than a toast
   provider, which is appropriate for persistent required-action guidance.
   It maps provider message type to accessible status/alert semantics but
   lacks stable event identifiers; its `message.summary` remains provider-
   localized content and is sanitized by Keycloak before rendering.
8. The live realm has no Google or GitHub brokers configured. No successful
   registration, MFA, email verification, reset, or provider flow can be
   verified without a disposable test account and provider/email setup.
9. Dashboard logout follows the provider redirect using `fetch` and then
   navigates to `/`; it does not have a confirmed provider logout completion
   signal. A successful global sign-out notification cannot be truthfully
   emitted from this client path as currently implemented.
10. Existing toast styling uses Core semantic colors and reduced-motion
    defaults, but does not fully specify the requested width, padding,
    typography, icon spacing, or mobile width.

## Baseline coverage matrix (historical)

| Area / operation | Authoritative source | Current feedback | Audit status |
|---|---|---|---|
| OIDC sign-in success | Validated callback and session cookies | Recovery-only query toast; provenance flaw found | IN_PROGRESS |
| OIDC callback failure | Callback validation / token endpoint | Persistent safe recovery page | IMPLEMENTED; browser recovery not verified |
| Session expiration | Protected API response / route boundary | Persistent recovery page; duplicate boundary guard | IMPLEMENTED; end-to-end expiry not verified |
| Registration | Keycloak | Shared provider message notice | IMPLEMENTED at renderer; event-code coverage not verified |
| Email verification / resend | Keycloak | Shared provider message notice | IMPLEMENTED at renderer; delivery not verified |
| Password recovery / reset | Keycloak | Shared provider message notice | IMPLEMENTED at renderer; email delivery not verified |
| OTP / TOTP / recovery codes | Keycloak | Shared provider message notice | IMPLEMENTED at renderer; live MFA not verified |
| Google / GitHub federation | Keycloak brokers | No providers in live realm | BLOCKED by provider credentials/configuration |
| Workspace creation | FastAPI mutation response | Success toast; failure toast plus inline error | IN_PROGRESS; duplicate failure feedback |
| Invitation create/revoke | FastAPI mutation response | Success/warning/error toasts | IMPLEMENTED in UI; delivery availability varies |
| Logout | Dashboard route and Keycloak end-session | Failure toast only; client uses fetch redirect | IN_PROGRESS; provider completion not confirmed |
| Dashboard welcome/onboarding | No authoritative completion event found | No production welcome event | NOT IMPLEMENTED |
| Cross-redirect success | OIDC callback | Query-string success marker | IN_PROGRESS; replace with one-time flash |

## Follow-up at audit time

- Introduce typed notification/event definitions and explicit deduplication.
- Add safe event-code mapping and avoid treating all 401 responses as expired
  sessions.
- Replace query-driven success with server-controlled flash delivery.
- Remove duplicate workspace-create failure toast.
- Improve notification sizing and interaction styling without adding another
  provider.
- Factor the Keycloak shared message renderer into a reusable macro.
- Record provider-dependent and currently unsupported workflows as blocked,
  not verified.
- Add focused tests for registry mapping, error codes, deduplication, flash
  consumption, and the actual callback outcome.

No evidence was found for a separate Keycloak or dashboard notification
provider, a production onboarding-completion event, or configured live social
providers. The complete notification implementation remains **IN_PROGRESS**.

## Implementation update

The baseline findings above have since been addressed in the dashboard and
shared Keycloak theme:

- OIDC success now uses a short-lived, per-event HttpOnly flash cookie signed
  with the validated access token. The URL event ID only selects the cookie;
  it cannot independently cause a success notification. Consumption is
  same-origin, no-store, and clears the matching cookie. Logout clears any
  outstanding flash cookies.
- Each callback gets a unique cookie name, avoiding cross-tab overwrites.
  Atomic consume across simultaneous requests is not guaranteed because the
  application has no shared one-time-token store.
- Authentication notification events are typed and emitted through
  `authNotify`; generic notifications deduplicate only when an explicit key is
  supplied.
- API error parsing maps stable codes and safe messages. An unknown HTTP 401 is
  no longer automatically described as an expired session. FastAPI errors
  share the standardized envelope while retaining correlation metadata.
- Workspace-create failures use the persistent form error instead of a
  duplicate toast. The shared Keycloak notice renderer and dashboard toast
  styling remain the single presentation paths for their respective surfaces.

Focused dashboard validation passed after the per-event flash-cookie change.
The latest dashboard lint, typecheck, and 64 Vitest tests also pass. Local
password login, MFA, email verification, recovery, and invitation delivery
have since been verified with disposable accounts. External provider
callbacks/cancellation/linking and production email delivery remain open, so
the report remains **IN_PROGRESS**.
