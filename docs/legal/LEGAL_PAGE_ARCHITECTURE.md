# Public legal page architecture

Status: **IN_PROGRESS**.

- Next.js owns `/legal`, `/privacy` and `/terms`; these App Router pages are
  outside the authenticated workspace route group. No middleware guards them.
- A shared `LegalShell` renders the Core logo, document navigation, theme
  control, sign-in action and footer. `LegalPage` renders truthful unpublished
  status, a heading-derived contents list and a related document link.
- The existing global theme provider and tokens power dark, light and system
  preferences. The header uses the existing Core logo and theme control.
- Unpublished pages carry `noindex`. There is no canonical or Open Graph claim
  for an effective legal document until an approved public origin is known.
- In development, `/privacy` renders the owner-supplied draft with a prominent
  unpublished notice, pending-field substitutions, contents navigation and
  Markdown tables. This preview is for review only. The production route renders
  `LegalPage` publication status; `/terms` renders status in both environments.
- No route offers a legal PDF or acceptance control. Those require an approved
  document source and authoritative version record.
- The review preview uses pinned `react-markdown` and `remark-gfm` dependencies.
  No backend dependency was added.

The target publication model is version-controlled approved content with an
explicit approval record and immutable version identifier. A later backend
acceptance store must check the authoritative published version and hash. The
current repository has neither approved content nor that store. See
[versioning](LEGAL_VERSIONING.md) and [acceptance](LEGAL_ACCEPTANCE.md).
