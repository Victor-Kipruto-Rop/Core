import Link from "next/link";
import { ArrowRight, BookOpen, CircleHelp } from "lucide-react";
import { DocsSearchLauncher } from "@/components/docs/docs-chrome";
import { DocsFeedbackForm } from "@/components/docs/docs-feedback-form";
import { getPublishedDocs } from "@/lib/docs-content";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Core Documentation",
  "Detailed dashboard, API, data workflow and operations guidance for the Core platform.",
  "/docs",
);

const startingPoints = [
  {
    title: "Getting started",
    description:
      "Understand the workspace-based flow and prepare for a deployment-dependent first run.",
    href: "/docs/getting-started",
  },
  {
    title: "Dashboard guide",
    description:
      "Find each workspace page, its current availability, permission checks and related workflow.",
    href: "/docs/dashboard-guide",
  },
  {
    title: "API route guide",
    description:
      "Browse audited route families, authentication behavior, asynchronous work and diagnostics.",
    href: "/docs/api-reference",
  },
];

const notPublishedResources = [
  {
    title: "Self-hosted installation",
    description:
      "A public installation and upgrade guide is not published; follow operator-provided deployment material.",
  },
  {
    title: "Core Python SDK",
    description:
      "There is no separately installable public Core SDK. Use the deployment OpenAPI contract.",
  },
  {
    title: "Cloud infrastructure reference",
    description:
      "Provider-specific infrastructure and production runbooks are operator material, not public guides.",
  },
];

const workflowSteps = [
  {
    title: "Sign in to your Core deployment",
    detail:
      "Use the dashboard origin and identity provider supplied by your operator.",
    status: "Deployment-dependent",
    href: "/docs/security",
  },
  {
    title: "Select an authorized workspace",
    detail:
      "Workspaces scope sources, pipelines, datasets and knowledge bases; access is checked by the API.",
    status: "Available by permission",
    href: "/docs/dashboard-guide#sign-in-and-select-a-workspace",
  },
  {
    title: "Choose a registered connector",
    detail:
      "A registry entry describes connector code, not provider credentials or network reachability.",
    status: "Connector-dependent",
    href: "/docs/data-sources/connectors",
  },
  {
    title: "Create, test and discover a source",
    detail:
      "Use the connector's schema and protected credential inputs; discovery and preview depend on connector capability.",
    status: "Available by permission",
    href: "/docs/data-sources/connectors#configure-and-validate-a-source",
  },
  {
    title: "Draft, validate and publish a pipeline",
    detail:
      "Resolve validation issues and publish a version before starting execution.",
    status: "Available by permission",
    href: "/docs/pipelines#draft-validate-and-publish",
  },
  {
    title: "Start an asynchronous run",
    detail:
      "A successful request means work was accepted; workers and integrations determine completion.",
    status: "Deployment-dependent",
    href: "/docs/pipelines#run-and-monitor",
  },
  {
    title: "Inspect tasks, logs and metrics",
    detail:
      "Use the run identifier to inspect task-level outcomes and diagnose failures before retrying.",
    status: "Available by permission",
    href: "/docs/monitoring#workspace-api-resources",
  },
  {
    title: "Review datasets and quality results",
    detail:
      "Verify registered versions, catalog metadata, classifications and quarantined records.",
    status: "Available by permission",
    href: "/docs/catalog",
  },
];

export default function DocsPage() {
  const articles = getPublishedDocs();

  return (
    <main className="docs-home" id="main-content">
      <header className="docs-home-hero">
        <p className="docs-eyebrow">Core platform · v0.1.0</p>
        <h1>Core Documentation</h1>
        <p>
          Find workspace workflows, API route guidance and operational
          references. Each guide describes the implemented behavior and its
          permission or deployment boundaries; the deployment OpenAPI schema
          remains authoritative for exact request and response contracts.
        </p>
        <DocsSearchLauncher className="docs-search-launcher docs-home-search" />
      </header>

      <section
        aria-labelledby="docs-guides-heading"
        className="docs-home-section"
      >
        <div className="docs-home-section-heading">
          <div>
            <p className="docs-eyebrow">Start here</p>
            <h2 id="docs-guides-heading">Choose a reliable starting point.</h2>
          </div>
          <span>
            Sign-in, connector availability and execution depend on your Core
            deployment.
          </span>
        </div>
        <div className="docs-quick-grid">
          {startingPoints.map((item) => (
            <Link className="docs-quick-card" href={item.href} key={item.title}>
              <span className="docs-card-icon">
                <BookOpen aria-hidden="true" size={18} />
              </span>
              <span className="docs-quick-card-copy">
                <small>Core v0.1.0</small>
                <strong>{item.title}</strong>
                <span>{item.description}</span>
                <span className="docs-card-link">
                  Open guide <ArrowRight aria-hidden="true" size={14} />
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="docs-directory-heading"
        className="docs-home-section"
      >
        <div className="docs-home-section-heading">
          <div>
            <p className="docs-eyebrow">Reference library</p>
            <h2 id="docs-directory-heading">Browse all published guides.</h2>
          </div>
          <span>{articles.length} guides · current documentation release</span>
        </div>
        <div className="docs-quick-grid">
          {articles.map((article) => (
            <Link
              className="docs-quick-card"
              href={`/docs/${article.slug}`}
              key={article.slug}
            >
              <span className="docs-card-icon">
                <BookOpen aria-hidden="true" size={18} />
              </span>
              <span className="docs-quick-card-copy">
                <small>{article.category}</small>
                <strong>{article.title}</strong>
                <span>{article.description}</span>
                <span className="docs-card-link">
                  Read reference <ArrowRight aria-hidden="true" size={14} />
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="docs-unpublished-heading"
        className="docs-home-section docs-unpublished"
      >
        <div className="docs-home-section-heading">
          <div>
            <p className="docs-eyebrow">Publication status</p>
            <h2 id="docs-unpublished-heading">
              References that are not published yet.
            </h2>
          </div>
          <span>
            These gaps are identified rather than filled with unverified steps.
          </span>
        </div>
        <ul className="docs-unpublished-list">
          {notPublishedResources.map((resource) => (
            <li key={resource.title}>
              <strong>{resource.title}</strong>
              <span>{resource.description}</span>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="docs-quickstart-heading"
        className="docs-home-section docs-quickstart"
      >
        <div className="docs-home-section-heading">
          <div>
            <p className="docs-eyebrow">End-to-end data path</p>
            <h2 id="docs-quickstart-heading">Follow a workspace workflow.</h2>
          </div>
          <span>
            This sequence is an orientation, not a runnable quickstart. Open
            each linked guide for the API, dashboard steps and limitations.
          </span>
        </div>
        <ol className="docs-quickstart-list">
          {workflowSteps.map((step, index) => (
            <li key={step.title}>
              <span aria-hidden="true" className="docs-quickstart-number">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3>{step.title}</h3>
                <p>
                  {step.detail}{" "}
                  <Link href={step.href}>Read the detailed guide</Link>
                </p>
              </div>
              <span
                className={
                  step.status === "Available" ||
                  step.status.includes("Available by permission")
                    ? "docs-step-status is-available"
                    : "docs-step-status"
                }
              >
                {step.status}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="docs-popular-heading"
        className="docs-home-section docs-home-bottom"
      >
        <div>
          <p className="docs-eyebrow">Support and references</p>
          <h2 id="docs-popular-heading">Continue with a specific reference.</h2>
          <ul className="docs-popular-links">
            <li>
              <Link href="/docs/api">Open deployment OpenAPI reference</Link>
            </li>
            <li>
              <Link href="/docs/security">Review security boundaries</Link>
            </li>
            <li>
              <Link href="/docs/troubleshooting">
                Troubleshoot a failed workflow
              </Link>
            </li>
          </ul>
        </div>
        <div className="docs-support-card">
          <CircleHelp aria-hidden="true" size={20} />
          <div>
            <h2>Need help?</h2>
            <p>
              Check current service health or contact the team with a request ID
              and a sanitized error.
            </p>
            <div>
              <Link href="/status">System status</Link>
              <Link href="/contact">Contact support</Link>
            </div>
          </div>
        </div>
      </section>
      <DocsFeedbackForm pageSlug="index" pageVersion="0.1.0" />
    </main>
  );
}
