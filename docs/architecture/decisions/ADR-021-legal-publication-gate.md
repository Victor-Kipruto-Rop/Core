# ADR-021: Legal publication gate

- Status: Accepted as an interim safety boundary; final content architecture
  remains pending approved documents.
- Context: Existing `/privacy` and `/terms` pages were short descriptions, not
  legally approved policies. The repository lacks an operator identity,
  jurisdiction, approved text, effective dates, retention schedule and
  authoritative acceptance records. Authentication footers already link to
  those routes.
- Decision: Keep the routes public and useful, but render explicit unpublished
  status rather than an unapproved agreement. Use one Core-branded legal shell
  for overview, policy-status and future published content. Mark unpublished
  pages `noindex`. Store the owner draft in `docs/legal/` and allow a clearly
  labeled development-only review preview. Production renders publication
  status, not the draft. The draft is not a source of public agreement text or
  acceptance. Do not activate versioned
  acceptance or a public PDF until an approved immutable version exists.
- Alternatives: Publish generated policy text immediately; retain the short
  pages and imply they are complete; block the routes entirely.
- Consequences: Authentication links reach truthful public pages. Full legal
  documents, versioning, PDF and acceptance remain unimplemented and tracked
  as approval-dependent work. A later ADR or amendment must select and verify
  the authoritative published-content and acceptance store before release.
- Evidence: `docs/legal/LEGAL_INFORMATION_AUDIT.md` and
  `docs/legal/COMPLETION_REPORT.md`.
