# Phase 3: authenticated private staging acceptance

The release gate in #61 cannot close until Phase 1 and #60 pass. The
credential-bearing browser smoke here is intentionally separate from the
ordinary Playwright suite: its existing local identity tests can create and
delete users through loopback Keycloak and Mailpit, while ordinary dashboard
browser fixtures mock API responses. Neither is remote staging acceptance.
Do not repoint those local-mutating tests at a remote login URL.

## Prerequisites

Use only the approved **isolated, synthetic** HTTPS staging environment.
The three private `.test` origins must resolve to the approved guest and use
trusted TLS. Require host/network egress policy independently of the browser
routing filter. No production secrets, real identities, proxy bypasses,
external providers or public resources.

Create two dedicated test identities with different passwords and enrolled
TOTP credentials, verified test emails, and active membership in separate
synthetic workspaces. One has the built-in owner role in workspace A, the
other the built-in viewer role in workspace B (created by a distinct
fixture administrator). Each has no membership in the other's workspace.
Both have completed onboarding; neither needs a model or provider.
Use email names beginning `core-stage-` and ending in a reserved `.test`
domain, and workspace slugs beginning `core-stage-`. Obtain the real
synthetic workspace UUIDs from the approved staging API. Do not use this
runner for account provisioning, deletion or testing real email delivery.

Set these variables using a secure local shell/secret injection; do **not**
commit a dotenv file, paste secrets into chat or send them to another service.

| Configuration keys | Values |
| --- | --- |
| `CORE_STAGE_AUTH_ACCEPTANCE` | `1` (explicit synthetic-only opt-in) |
| `CORE_STAGE_DASHBOARD`, `CORE_STAGE_IDENTITY`, `CORE_STAGE_API` | Three distinct canonical HTTPS private origins, using the actual approved names |
| `CORE_STAGE_OWNER_EMAIL`, `CORE_STAGE_OWNER_PASSWORD`, `CORE_STAGE_OWNER_TOTP_SECRET` | First synthetic identity; Base32 seed only |
| `CORE_STAGE_OWNER_WORKSPACE_ID`, `CORE_STAGE_OWNER_WORKSPACE_SLUG` | Actual synthetic workspace A |
| `CORE_STAGE_VIEWER_EMAIL`, `CORE_STAGE_VIEWER_PASSWORD`, `CORE_STAGE_VIEWER_TOTP_SECRET` | Distinct synthetic identity |
| `CORE_STAGE_VIEWER_WORKSPACE_ID`, `CORE_STAGE_VIEWER_WORKSPACE_SLUG` | Actual synthetic workspace B |

Ensure the browser runner clock is synchronized. Ensure existing Chromium
from the pinned Playwright toolchain is available. Use a disposable runner
with no prior browser profile. Run from the reviewed checkout:

```bash
cd apps/dashboard
pnpm test:staging-auth-config
node scripts/verify-private-staging-auth.mjs
```

The second command fails closed on incomplete configuration; it never
substitutes a mocked API, development session, real provider, or a skipped
test. It checks anonymous BFF access, password and MFA login for both fixture
roles, verified active identity, opaque protected session cookies, real
workspace context/inventory, own and foreign dataset access, credential
metadata, API key and service-account listing authorization, responsive navigation, explicit viewer deep-link
denial, cross-origin logout rejection, and Core logout plus revoked opaque
session replay denial. It does not use admin APIs, create/delete workspaces,
send emails, modify roles or run pipelines/AI. It leaves the two fixture
accounts intact. It follows the validated public provider logout URL but does
not make claims about provider-wide SSO or logout across replicas.

It records only fixed pass/fail step labels, not passwords, cookies, raw
HTTP bodies, action links or screenshots. Do not extend error logging or
enable Playwright tracing/video without a separate redaction review. If it
fails, record the step and preserve redacted evidence. A failure or missing
environment is not a pass.

## Remaining lifecycle acceptance (not covered by this smoke)

Use isolated test identities and private Mailpit. Record exact candidate
SHA/image IDs, names of test cases, relevant sanitized HTTP status and audit
outcomes, and clean up only the synthetic fixtures with approval.

- **Identity lifecycle:** registration, verification before protected
  access, resend, expired/replayed email action, initial MFA enrollment,
  bad TOTP, recovery codes use/reuse, reset preserving MFA, password reuse
  denial, logout at provider, new login; no direct-password grant.
- **Sessions:** expiry and refresh rotation with short controlled fixture
  lifetime, reused refresh denial, revocation across competing browser
  sessions and, if configured, replicas. Verify server session-store failure
  fails closed. Test origin rejection and replay with one known valid
  synthetic session. Revoke all remaining fixture sessions after acceptance.
- **Provisioning:** standalone onboarding outside main dashboard; no-AI
  skip; verified activated workspaces, consent, incomplete onboarding route
  protection and invitation acceptance for a new verified synthetic user.
- **Membership and security:** full owner/admin/viewer permissions matrix;
  invite expiry/replay, suspended membership denial, role changes taking
  effect on existing session, last-owner protection, service account/API-key
  scoping, credential metadata only and secret handling. Mutating tests must
  use scoped disposable synthetic records.
- **Full route walk:** read the actual navigation for each scoped role and
  visit every permitted sidebar and record detail route at desktop and
  mobile widths. Record actual API response status per page, absence of
  unauthorized data, empty/error/retry states, keyboard/focus and visual
  behavior; check blocked direct navigation across roles and workspaces.
  No mock route responses or screenshot-only proof. Distinguish intentionally
  disabled provider/model features from broken services.
- **Security negatives:** invalid issuer/audience/state/nonce, unsupported
  redirect, invalidated session, malformed inputs, role/permission and
  foreign object access. Use actual reviewed APIs with approved fixtures.

Close #61 only on complete dated evidence. This smoke's offline configuration
tests are not evidence that the actual browser acceptance ran.

### Legacy account lifecycle and project access reconciliation

Identity deletion is disabled by default (`IDENTITY_DELETION_ENABLED=false`).
The API and background worker must both remain disabled until the operator has
approved the deletion/retention policy and an isolated staging rehearsal with
a synthetic identity proves authorization, recent authentication/MFA policy,
ownership protection, concurrency, auditable anonymization, scoped Keycloak
client permissions, delivery/retry behavior, and session revocation. Enabling
requires an explicitly configured identity client; merely configuring the client
does not enable deletion. A pending deletion request is not evidence of upstream
identity removal. Never try this flow against a live customer.

Test the project access matrix with independent synthetic active, suspended,
removed and foreign members. Verify workspace and project scopes for listing,
reading, creating, changing and archiving, environment access, encrypted
variable writes and secret non-disclosure. Verify the last active owner survives
concurrent ownership transfer, membership changes and account deletion.
