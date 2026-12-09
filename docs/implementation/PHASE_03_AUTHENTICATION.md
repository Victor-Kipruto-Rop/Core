# Phase 03: Authentication

Current infrastructure reconciliation (2026-12-08): the MinIO image and
integration blockers described in the historical status below are resolved
locally by the pinned official-source build and passing Compose object test.
External Google/GitHub callbacks and production SMTP remain unverified. See the
[remaining work tracker](PHASE_01_TO_08_REMAINING_WORK_TRACKER.md).

- Objective: Add identity and authorization.
- Scope: OAuth/OIDC boundary, access control, tenant-aware authorization and secure sessions.
- Dependencies: Phase 02 API foundations.
- Planned deliverables: Identity integration and RBAC policy boundaries.
- Architecture references: ADR-008 and security documentation.
- Testing: Identity flows, tenant isolation, access denial and secret handling.
- Acceptance: No cross-tenant access and no credentials in logs or browser assets.
- Definition of done: Implemented and security verified.
- Status: IN_PROGRESS. Local password login/registration, TOTP enrollment and
  valid-code sign-in, recovery-code generation/sign-in, invitation email
  delivery, and the 48-case authentication viewport/accessibility/screenshot
  matrix are verified. Google/GitHub brokers are enabled and reach their
  provider sign-in pages, but authorized-account callbacks, real provider
  cancellation, and account linking remain unverified. Production SMTP and
  sender-domain configuration remain external blockers.
- Infrastructure verification: PostgreSQL, Redis, and Qdrant are healthy in
  the isolated Compose network; their real integration tests pass from a
  one-off API container on that network. MinIO remains unavailable because the
  configured Quay image returns 401 and the official Docker Hub pull is denied.
- External verification still required: authorized Google/GitHub accounts,
  confirmation of the Google OAuth app branding, production email credentials
  and sender-domain authentication, and an approved accessible MinIO image.
- Auth error recovery work: IN_PROGRESS. Error templates now avoid raw provider messages and route restart actions through a fresh dashboard OIDC transaction; browser proof of successful recovery and dashboard access is still pending. See `docs/authentication/AUTHENTICATION_AUDIT.md`.
- Authentication reference audit: `docs/frontend/AUTHENTICATION_REFERENCE_AUDIT.md`.
- Authentication textbox audit: `docs/frontend/AUTHENTICATION_TEXTBOX_AUDIT.md`.
- Authentication icon presentation: Error pages use contextual outline icons in centered, transparent 48px slots; the restart-cookie glyph has no background. Theme switching and password visibility retain keyboard-operable controls. The phase remains IN_PROGRESS for the account-dependent flows above.
- Legal extension: Keycloak and dashboard auth footers link to public legal-status routes. No approved Terms version or authoritative acceptance record exists; see `docs/legal/COMPLETION_REPORT.md`. Registration acceptance remains IN_PROGRESS.
