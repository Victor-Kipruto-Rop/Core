import Link from "next/link";
import { PageHeading } from "@/components/page-heading";
import { DocsBreadcrumbs } from "@/components/docs/docs-chrome";
import { DocsFeedbackForm } from "@/components/docs/docs-feedback-form";
import { API_DOCS_URL, pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "API reference",
  "Review current Core API resource families and open the configured deployment OpenAPI reference.",
  "/docs/api",
);

const resourceGroups = [
  {
    title: "Workspaces, identity and access",
    resources:
      "Workspace context and onboarding, identity sessions, memberships, invitations, roles, permissions, API keys, service accounts, credentials and audit logs.",
  },
  {
    title: "Connectors and pipelines",
    resources:
      "Connector registry, workspace data sources, tests, discovery, previews, sync runs, pipeline drafts, validation, published versions, schedules, triggers and run tasks.",
  },
  {
    title: "Processing, catalog and storage",
    resources:
      "Processing runs and quarantine, datasets and versions, field classification, glossary, lineage, storage connections, objects, uploads, downloads, retention, legal holds and exports.",
  },
  {
    title: "Monitoring and notifications",
    resources:
      "Workspace and platform monitoring, services, pipelines, logs, traces, alerts, inbox notifications, delivery channels, alert rules and escalation policies.",
  },
  {
    title: "Knowledge bases, retrieval and evaluation",
    resources:
      "Knowledge bases, documents, indexing jobs, quotas, snapshots, access grants, retrieval, conversations, prompt templates, evaluation sets and model comparisons.",
  },
  {
    title: "Public documentation feedback",
    resources:
      "Anonymous, rate-limited feedback is validated and persisted by the Core API; the marketing site forwards submissions server-side.",
  },
];

export default function ApiReferencePage() {
  return (
    <main className="docs-page" id="main-content">
      <article className="docs-article">
        <DocsBreadcrumbs category="API" title="API reference" />
        <PageHeading
          description="Use the OpenAPI schema from the Core deployment you are authorized to access. Request fields and availability can differ by release and configuration."
          eyebrow="Core API · v0.1.0"
          title="API reference"
        />
        <div className="docs-markdown docs-api-content">
          <section className="docs-api-callout">
            <h2 id="api-reference-url">Open the deployment API reference</h2>
            <p>
              Core generates its OpenAPI document from the FastAPI routes and
              schemas in the running API. The public documentation site does not
              proxy API credentials or provide a Try It console.
            </p>
            {API_DOCS_URL ? (
              <a href={API_DOCS_URL} rel="noreferrer" target="_blank">
                Open configured API reference
              </a>
            ) : (
              <p className="docs-api-unavailable" role="status">
                No public API reference URL is configured for this site. Contact
                your Core operator for the authorized deployment URL.
              </p>
            )}
            <p>
              The OpenAPI schema is served by the API at{" "}
              <code>/openapi.json</code>; interactive Swagger UI is served at{" "}
              <code>/docs</code>.
            </p>
          </section>
          <section
            aria-labelledby="api-resources-heading"
            className="docs-api-resources"
          >
            <h2 id="api-resources-heading">
              Implemented API resource families
            </h2>
            <p>
              The list below summarizes route groups registered by the current
              API. It is not a substitute for the versioned schema.
            </p>
            <div className="docs-api-resource-grid">
              {resourceGroups.map((group) => (
                <article key={group.title}>
                  <h3>{group.title}</h3>
                  <p>{group.resources}</p>
                </article>
              ))}
            </div>
          </section>
          <section
            aria-labelledby="api-request-heading"
            className="docs-api-security"
          >
            <h2 id="api-request-heading">
              Request paths and asynchronous work
            </h2>
            <p>
              Domain routes use the <code>/api/v1</code> prefix. For example,
              data-source routes are workspace-scoped beneath{" "}
              <code>{"/api/v1/workspaces/{workspace_id}/data-sources"}</code>.
              The generated schema defines the exact methods, request bodies,
              permissions and response models.
            </p>
            <p>
              Pipeline run requests are asynchronous. A successful acceptance
              response means work was queued, not that it completed; inspect the
              returned run and task status, logs and metrics.
            </p>
            <Link href="/docs/api-reference">Read the audited route guide</Link>
          </section>
          <section className="docs-api-security">
            <h2 id="api-authentication">Authentication, errors and safe use</h2>
            <p>
              In production, versioned <code>/api/v1</code> routes require an{" "}
              <code>Authorization</code> or <code>X-API-Key</code> header,
              except the authentication route group. Route-level workspace
              membership and permissions still apply. Use only a credential
              issued for an environment you are authorized to access.
            </p>
            <p>
              Structured errors include a machine-readable code and
              <code>meta.request_id</code>. Keep the request ID and sanitized
              error details when troubleshooting; do not share credentials or
              source records.
            </p>
            <p>
              The public documentation site does not accept API tokens, execute
              state-changing calls or provide a Try It proxy. Browser CORS and
              production mutation settings can further restrict direct calls.
            </p>
            <Link href="/docs/security">Read security and access guidance</Link>
            <span aria-hidden="true"> · </span>
            <Link href="/docs/dashboard-guide">Read the dashboard guide</Link>
          </section>
        </div>
        <DocsFeedbackForm pageSlug="api" pageVersion="0.1.0" />
      </article>
    </main>
  );
}
