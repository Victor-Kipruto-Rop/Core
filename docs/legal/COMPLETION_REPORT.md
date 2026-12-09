# Core legal implementation report

Date: 2026-12-08. **Technical status: IN_PROGRESS. Publication status:
PENDING_LEGAL_APPROVAL.**

## Repository audit

The existing `/privacy` and `/terms` pages were short descriptions, without
approved policy text, effective dates or version metadata. Next.js exposes
public App Router pages outside the authenticated workspace group. Dashboard
and Keycloak auth footers link to these routes. Keycloak registration invokes
an inherited Terms checkbox macro but does not record an approved Core version.
FastAPI has account, workspace, connector, ingestion, pipeline and audit models,
but no legal-document or legal-acceptance model. Local Compose services do not
establish production hosting or processor details. Full findings and sources are
in [the audit](LEGAL_INFORMATION_AUDIT.md).

The owner supplied a 1.0.0 Privacy Policy draft. It contains literal approval
placeholders and proposed commitments. It is preserved verbatim in
[`OWNER_PRIVACY_POLICY_DRAFT.md`](OWNER_PRIVACY_POLICY_DRAFT.md). Development
renders an explicitly unpublished review preview; production shows publication
status. Unresolved fields are replaced with pending-confirmation notices.
Effective and publication dates remain pending. No owner-approved Terms text
has been supplied.

## Implemented this pass

- Public `/legal`, `/privacy` and `/terms` routes with a shared Core
  header, breadcrumb, responsive contents navigation, theme control, related
  document links, and footer. Each reports that no policy is published. The
  development Privacy route previews the owner draft; production shows status.
- `noindex` metadata on all three unpublished pages.
- Keycloak legal footer URLs normalize the client base URL and open in a new
  tab, preserving entries on the authentication form. Dashboard auth and
  workspace onboarding expose the same public routes.
- Source-backed legal, cookie, provider, processing and retention audits;
  separate Privacy and Terms review drafts; an architecture decision and
  Mermaid source/preview diagrams.
- Pinned Markdown-rendering dependencies for the development Privacy preview.

No PDF, print-document action, previous-version link or acceptance control is
offered for unpublished content. The basic browser print stylesheet does not
make an unpublished page into a legal document.

## Verification

Dashboard lint and typecheck passed. The full Vitest run passed 60/60 after a
single unrelated OIDC callback test exceeded its default five-second timeout
under load; the focused test passed, and the suite passed with a 15-second
timeout. Final dashboard lint, typecheck and selected-file Prettier checks
passed. The frozen offline lockfile check passed. An initial optimized build
in the shared `.next` output failed during page-data collection with
`PageNotFoundError: /_document`; an isolated
`NEXT_DIST_DIR=.next-legal-production` build passed, generating 16 static
pages. Its `/privacy` HTML contains publication status, without the owner
draft introduction or development draft notice.

The legal browser suite passed two tests; its live Keycloak footer test was
skipped because `CORE_KEYCLOAK_E2E_URL` was not set. The Privacy preview test
verified its unpublished status, draft update date (not an effective date),
unresolved-contact text, absence of bracketed placeholders, contents links,
dark/light themes, mobile widths 320/390/768, no horizontal overflow, and an
Axe WCAG 2/2.1/2.2 A/AA scan with no violations. Screenshots are in
`docs/legal/screenshots/`:
[desktop dark](screenshots/privacy-draft-preview-desktop-dark.png) and
[mobile light](screenshots/privacy-draft-preview-mobile-light.png).
The dashboard server was started separately on port 3391 because Playwright's
built-in server check reported ports 3100 and 3200 as occupied in this
environment. A previous live Keycloak footer test passed 1/1 with a dashboard
server on its configured `localhost:3001` origin, opening both legal routes in
new tabs while preserving the login form.

## Approval and implementation blockers

1. The operator identity, jurisdiction, verified contacts, hosting locations,
   subprocessors, retention/deletion practices and applicable legal obligations
   remain unconfirmed. See [review checklist](LEGAL_REVIEW_CHECKLIST.md).
2. The supplied Privacy Policy is a draft with placeholders. Proposed claims
   about lawful bases, AI training, breach response and regional rights need
   owner and qualified legal review. No Terms text or approval record exists.
3. No authoritative published-document/version model, immutable content hash,
   PDF source, acceptance persistence, updated Terms gate or social-registration
   acceptance is implemented. Registration must not claim an accepted Core
   version until these are in place.
4. Registration required actions and successful Google/GitHub authentication
   remain subject to the Phase 03 test-account and provider-configuration
   blockers. The Keycloak footer links passed a local browser check, but a
   complete production auth-flow audit remains outstanding.
5. Account-backed legal acceptance and an approved content/version model remain
   outstanding. Production browser behavior and live Keycloak footer coverage
   still require a configured test realm. Do not mark the legal work complete
   or publish the drafts.

## Next authorized release work

A read-only re-audit produced owner-and-counsel review drafts, a line-cited
evidence table, open questions and a conflict list. These are linked from the
[legal README](README.md). The owner-fact fields remain unresolved; no
authoritative operator identity, contact, service footprint, age policy or
billing status was verified. The Terms route remains status-only and nothing
from this review package was published, deployed or offered for acceptance.

After owner facts and counsel-approved documents arrive, implement a single
authoritative published-version source, immutable archive, server-verified
acceptance, Keycloak/social registration gate, approved-content PDF generation,
and full browser/database verification. Record publication authorization and
effective dates before switching public pages from status to policy content.
