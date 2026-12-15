# Public marketing site

The public website is a separate Next.js workspace at `apps/marketing`. It is
kept separate from `apps/dashboard`: the dashboard's `/` route is the
authenticated workspace entry, while the marketing app owns the public
homepage, product and pricing information, documentation and SEO routes.

## Local development

```sh
pnpm --filter @platform/marketing dev
```

The site listens on `http://localhost:3002`.

## Configuration

| Variable                      | Purpose                                                      | Default / behavior                                                                                  |
| ----------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`        | Canonical origin for metadata and the sitemap                | If unset, the site is `noindex` and `robots.txt` disallows crawling.                                |
| `NEXT_PUBLIC_DASHBOARD_URL`   | Destination for sign-in, registration and product demo links | `http://localhost:3001`                                                                             |
| `CONTACT_SUPPORT_EMAIL`       | API-side support recipient for contact inquiries             | Required before the Core API accepts public contact submissions.                                      |
| `NEXT_PUBLIC_API_DOCS_URL`    | Public OpenAPI reference for the configured deployment       | If unset, the API reference page explains that no public URL is configured.                         |
| `API_BASE_URL`                | Server-side Core API origin used by status and contact        | If unset, live monitoring and contact submission are unavailable.                                  |
| `NEXT_PUBLIC_SOURCE_CODE_URL` | Official source-code repository link shown in the footer     | If unset, no GitHub link is displayed.                                                              |
| `MARKETING_MAINTENANCE_MODE`  | Enables the public maintenance response                      | Set to `true` to return a no-store HTTP 503 for page requests. Static Next assets remain available. |

Do not set a production origin until the deployment owner confirms the
canonical domain. The marketing site uses the Core API for contact submissions
and does not implement a published pricing catalog. The status page displays a limited
live feed from the configured Core API; its coverage and operational
limitations are documented below. The pricing route is an informational page
that explicitly identifies plan and billing details as unpublished; it does
not offer checkout or collect payment data.

## Documentation portal

The public documentation portal is served by the marketing app at `/docs`.
Guides are Markdown files with YAML frontmatter in
`src/content/docs/`; published routes, sidebar navigation, metadata, search
index and sitemap entries are generated from those articles. Planned articles
are omitted from public navigation and search. Run
`pnpm --dir apps/marketing docs:validate` to check article metadata, unique
slugs, internal article links and heading anchors; the same validation runs
before a production build.

The portal includes keyboard-accessible search, responsive navigation,
article breadcrumbs and tables of contents, syntax-highlighted examples with
copy controls, and an API reference page. It uses only the current documented
release (`0.1.0`); version switching and historical release guides are not
published. The API page links to the deployment-generated OpenAPI contract
only when `NEXT_PUBLIC_API_DOCS_URL` is configured. The public site does not
provide an authenticated Try It proxy. Each documentation article, API
reference and documentation index includes helpful/not-helpful feedback. A
positive vote is submitted immediately; a negative vote offers improvement
categories and optional details. The marketing app sends the request through
its same-origin `/api/docs-feedback` route to the public Core API
`POST /public/docs/feedback` endpoint using server-only `API_BASE_URL`.
Feedback is validated, rate-limited and persisted in PostgreSQL with the
page slug/version; user identity and client IP are not included in the
feedback record. The widget shows success only after the API confirms the
commit, and reports configuration or backend errors without presenting them
as success. Python SDK and self-hosted installation guides are not published.

The dashboard guide describes the implemented workspace navigation and
dashboard workflows, and explicitly separates pages marked Planned from
available screens. The API route guide summarizes the registered API v1
families, production authentication and mutation gates, route-level workspace
permissions, structured errors, asynchronous runs and CORS limits. Its route
summaries are verified against the
[API router](../../apps/api/src/platform_api/api/v1/router.py) and the
endpoint modules; the deployment OpenAPI schema remains authoritative for
exact request/response contracts and environment-specific behavior.
Getting Started describes a workspace-based flow and does not invent a
separate project resource.

To link the dashboard Help screen to the portal, configure the public
`NEXT_PUBLIC_DOCS_URL` as an absolute HTTP(S) URL ending in `/docs` (for
example, `https://docs.example.test/docs`). For Docker Compose, set it for the
dashboard image build; changing it requires rebuilding the dashboard.
Configure `NEXT_PUBLIC_STATUS_URL` as an absolute HTTP(S) URL ending in
`/status` to link the dashboard Help screen to the public status page. If it is
unset, the dashboard derives `/status` from `NEXT_PUBLIC_DOCS_URL` when
available. For Docker Compose, set it for the dashboard image build.

The `predev`, `prebuild` and `prestart` scripts synchronize the official
wordmark, mark, favicon, Open Graph image, dashboard demonstration screenshot
and standalone maintenance stylesheet from their canonical repository
locations into the marketing app's public directory.

## Public routes

The homepage contains the hero, Product, Features and Solutions summaries,
supported integrations, workflow, FAQ and supporting marketing sections.
Product, Features, Solutions, Integrations and Pricing also have dedicated
routes. The sitemap lists each public route once.
Documentation, status, contact, about, privacy, terms, security and error
routes remain separate. Sign-in and registration lead to the dashboard origin.
The standalone `/changelog` page summarizes the current documented version
(`0.1.0`) and links each capability to its guide. It does not invent release
dates or present repository development history as customer-facing release
notes; deployment and permission dependencies remain explicit.

The primary navigation and footer link Product, Features, Solutions and
Integrations to their corresponding homepage sections. Pricing and other
resources retain their dedicated routes. The primary navigation indicates the
current homepage section accessibly.

The integration directory is based on the implemented connector registry.
Connector entries are labeled Supported to describe implemented connector
code, not a guarantee of provider account access or deployment availability.
Search, category filters, expandable details and the initial results limit
operate on that same registry; the site does not list unimplemented roadmap
connectors as supported.
The privacy and terms pages are publication-status notices and are `noindex`, in line with
[ADR-021](../architecture/decisions/ADR-021-legal-publication-gate.md); they
do not expose owner drafts or ask visitors to accept unpublished terms.

System status, pricing, contact details, compliance and security statements
must remain explicit when no authoritative source is configured. Do not
replace those notices with fabricated operational or commercial data.

## Public status feed

The public `/status` page uses same-origin server routes that proxy only the
allow-listed public status endpoints. Set the server-only `API_BASE_URL` to
the Core API origin; no API credential is sent by the marketing server. The
API reads its configured internal Prometheus backend and exposes sanitized
data without infrastructure labels.

The public catalog groups the website, dashboard, Core API, authentication and
data-operation services. Only the Core API scrape target is monitored; other
catalog entries are displayed as unknown, not as measured uptime. Its state is
also unknown when monitoring data is missing or stale, and overall platform
health remains unknown because website, dashboard and authentication probes
are not connected. Request success and response-time figures are shown only
when the selected period has enough real request samples. Daily uptime history
is derived from recorded 15-second API scrapes; days below 80% expected scrape
coverage are marked incomplete, and missing days are omitted. The local
Prometheus configuration retains 15 days by default, so longer history may be
unavailable.

Public incident and maintenance publishing, subscriptions, RSS/webhooks,
operator controls, external probes and independent status hosting are not
implemented. The status page is not an independent outage channel: it depends
on the marketing deployment, Core API and Prometheus. See
[ADR-043](../architecture/decisions/ADR-043-public-system-status-feed.md) for
the data and security boundary.

## Homepage design

The homepage presents a centered hero and animated data flow, supported-logo
strip, Product, Features and Solutions summaries,
workflow, searchable Integrations directory, FAQ, final CTA and shared footer.
The standard site navigation and footer are used on error routes. The
maintenance route uses its own compact brand/status header and footer instead,
without duplicating the standard site chrome.
Section titles are centered. The summaries link visitors to matching sections;
full details remain on the dedicated Product, Features and Solutions routes.

Connector cards use the same registry and Supported label as the integrations
directory. A shared, borderless connector-logo component is used in both
places. Recognizable provider marks use CC0 Simple Icons, with Google Drive
using Google's official multicolor product icon. Generic protocols, file
formats and storage interfaces use Lucide icons or concise format marks rather
than a misleading vendor logo. The homepage directory supports search,
category filtering, expandable details and an accessible empty state.

The SVG data-flow paths are measured from the rendered source, engine and
destination nodes. Each path has its own moving marker, and markers are hidden
when reduced motion is requested or the diagram stacks on small screens. The
desktop navigation links are centered independently of the account actions.

## Product and marketing sections

Product, Features, Solutions, Integrations and Pricing each have dedicated
routes, with concise Product, Features, Solutions and Integrations sections on
the homepage. The product page explains the lifecycle, subsystem architecture,
capabilities, supported integrations and implementation-backed security
controls. Its dashboard image is clearly labeled as an illustrative local
demonstration with sample data, not a live account or production metrics.

The pricing page states that approved plan names, prices, usage limits and
billing terms are not published yet and links to contact options. The Pricing
navigation item links directly to `/pricing`.

The product security summary links to the dedicated security page and repeats
only its currently documented controls. It explicitly avoids certification,
independent-audit, service-level or production-readiness claims.

All marketing routes share a readable type scale: 12px minimum for compact
labels, 16px body text, 28 to 36px section headings and display headings capped
at 56px. The 403, 404, 500 and 503 screens use a restrained centered error card
with a clear status code, message and recovery action. This remains visually
distinct from the grid-backed maintenance status frame.

## Contact submissions

`/contact` presents a centered form with required names, email, subject and message,
plus optional company. The marketing app posts to its same-origin `/api/contact`
proxy, which forwards to the Core API at `API_BASE_URL` (`POST /api/v1/contact`).
Configure `CONTACT_SUPPORT_EMAIL` on the API and a verified SMTP sender using the
existing `SMTP_*` settings. In production, contact intake is unavailable until
both the API origin and support recipient are configured. Accepted inquiries are
stored in `contact_inquiries` before the API attempts the user confirmation and
support notification. Mail failures are logged by inquiry reference; there is no
retry queue yet. Apply the new Alembic migration before accepting submissions.
The API's shared rate limit is 30 requests per minute. A hidden honeypot field
rejects basic bot submissions. The existing `/privacy` link remains subject to
the legal publication gate.
