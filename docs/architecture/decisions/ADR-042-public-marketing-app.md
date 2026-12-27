# ADR-042: Separate public marketing application

- Status: Accepted
- Context: The dashboard's root route is an authenticated workspace entry and
  its root layout loads application providers. A public marketing homepage,
  documentation portal, SEO metadata and distinct navigation should not
  replace or burden that signed-in entry experience.
- Decision: Add `apps/marketing` as a separate Next.js workspace. Keep
  `apps/dashboard` as the product console. Deploy the public site and console
  on separately configured origins; route sign-in, registration and demo links
  to `NEXT_PUBLIC_DASHBOARD_URL`. Share the canonical Core brand manifest and
  workspace design tokens where appropriate, without hardcoding production
  domains. Author documentation as Markdown with validated frontmatter under
  `apps/marketing/src/content/docs`; generate article routes and navigation
  from that source. Keep the deployment OpenAPI contract external and
  credential-free, linked only when its public URL is configured.
- Alternatives: Replace the dashboard root with marketing content and move
  workspace entry; host all public pages inside the dashboard app; introduce a
  separate static-site framework.
- Consequences: Marketing content can define its own metadata, robots policy,
  sitemap and maintenance behavior. The two apps require separate deployment
  configuration. Public contact delivery is described in
  [ADR-045](ADR-045-public-contact-inquiries.md); the limited,
  Prometheus-backed public status feed is described in
  [ADR-043](ADR-043-public-system-status-feed.md). The homepage reuses the
  canonical connector registry and shared borderless logo component, uses
  responsive node-measured flow paths with reduced-motion-aware markers, and
  labels the workspace preview as illustrative. The documentation build checks
  article metadata and internal links. The dashboard Help screen links to the
  portal through `NEXT_PUBLIC_DOCS_URL`; API Try It requests remain
  unavailable. Persistent documentation feedback is implemented separately
  through the public endpoint described in
  [ADR-044](ADR-044-public-documentation-feedback.md).
- Constraints: Keep unpublished legal content status-only and `noindex` per
  [ADR-021](ADR-021-legal-publication-gate.md). Do not publish invented
  pricing, uptime, customer, certification or response-time claims.
- Verification: See the [public site guide](../../frontend/marketing-site.md)
  and the current [implementation tracker](../../implementation/IMPLEMENTATION_TRACKER.md).
