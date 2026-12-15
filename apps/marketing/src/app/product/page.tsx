import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Check,
  Database,
  HardDrive,
  Search,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { ConnectorLogo } from "@/components/connector-logo";
import { ProductArchitectureExplorer } from "@/components/product-architecture-explorer";
import { MARKETING_INTEGRATIONS } from "@/lib/integrations";
import { dashboardHref, pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Product overview",
  "Explore how Core connects supported sources, runs pipelines, validates and stores data, and supports catalog and retrieval workflows.",
  "/product",
);

const lifecycleStages = [
  {
    title: "Connect",
    description: "Databases, APIs, files and events",
  },
  {
    title: "Ingest",
    description: "Batch reads and event triggers",
  },
  {
    title: "Transform",
    description: "Validate, enrich and version",
  },
  {
    title: "Store",
    description: "Datasets, object storage and exports",
  },
  {
    title: "Deliver",
    description: "Catalog, applications and retrieval",
  },
];

const platformFoundations = [
  "Server-side authorization",
  "Data quality",
  "Schedules and retries",
  "Operational monitoring",
];

const architecturePlanes = [
  {
    name: "Control plane",
    description:
      "Configure workspaces, pipelines, schedules and the metadata that describes each workflow.",
    components: ["Workspace settings", "Pipeline definitions", "Schedules"],
  },
  {
    name: "Execution plane",
    description:
      "Run connector and pipeline work, then inspect the status and outputs of each run.",
    components: ["Connector workflows", "Pipeline runs", "Quality checks"],
  },
  {
    name: "Data plane",
    description:
      "Work with source records, versioned datasets, configured object storage and knowledge bases.",
    components: ["Source records", "Versioned datasets", "Knowledge bases"],
  },
];

const productUseCases = [
  {
    title: "Bring source systems together",
    description:
      "Connect supported databases, APIs, files and storage through a consistent workflow.",
  },
  {
    title: "Keep pipeline work observable",
    description:
      "Schedule runs, review execution history and follow quality checks from one place.",
  },
  {
    title: "Prepare data for people and applications",
    description:
      "Organize datasets, add useful context and build source-backed retrieval workflows.",
  },
];

const securityPractices = [
  {
    title: "Authorization stays server-side",
    description:
      "Protected workspace operations are authorized by the API, not by navigation or client-side state.",
  },
  {
    title: "Browser tokens stay protected",
    description:
      "The dashboard uses a same-origin backend-for-frontend and HttpOnly access cookies.",
  },
  {
    title: "Connector credentials are isolated",
    description:
      "Connector credentials are resolved from workspace storage; inline secret values are rejected.",
  },
  {
    title: "External destinations are constrained",
    description:
      "Connector requests disable redirects and proxies and apply operator-controlled target restrictions.",
  },
];

type ProductCapability = {
  title: string;
  layer: string;
  description: string;
  points: string[];
  Icon: LucideIcon;
};

const productCapabilities: ProductCapability[] = [
  {
    title: "Connect",
    layer: "Data access",
    description:
      "Bring supported databases, APIs, files, storage and event sources into one connector workflow.",
    points: [
      "PostgreSQL, MySQL and MongoDB",
      "REST, GraphQL, files and supported storage",
    ],
    Icon: Database,
  },
  {
    title: "Orchestrate",
    layer: "Pipeline execution",
    description:
      "Run pipeline work on demand, on a schedule or from supported events.",
    points: [
      "Execution history, retries and cancellation",
      "Scheduled and event-driven runs",
    ],
    Icon: Workflow,
  },
  {
    title: "Process and validate",
    layer: "Data quality",
    description:
      "Transform data into versioned outputs and keep invalid records visible for review.",
    points: [
      "Schema checks and data profiling",
      "Quarantine records that need attention",
    ],
    Icon: Check,
  },
  {
    title: "Store and deliver",
    layer: "Data storage",
    description:
      "Publish and retrieve data through configured storage, dataset and export workflows.",
    points: [
      "Versioned datasets and S3-compatible storage",
      "Exports and bounded downloads",
    ],
    Icon: HardDrive,
  },
  {
    title: "Catalog and understand",
    layer: "Data context",
    description:
      "Find datasets and inspect the metadata and lineage that explain where they came from.",
    points: [
      "Search, profiles and glossary metadata",
      "Lineage and ownership context",
    ],
    Icon: Search,
  },
  {
    title: "Retrieve with context",
    layer: "Knowledge workflows",
    description:
      "Build knowledge bases and return source-backed results from authorized data.",
    points: [
      "Document indexing and hybrid search",
      "Citations and permission checks",
    ],
    Icon: ShieldCheck,
  },
  {
    title: "Monitor operations",
    layer: "Operational visibility",
    description:
      "Keep execution state and platform signals close to the work they describe.",
    points: [
      "Run status, logs and metrics",
      "Alerts and notification workflows",
    ],
    Icon: Activity,
  },
];

const featuredIntegrationNames = new Set([
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "REST API",
  "GraphQL",
  "CSV",
  "S3-compatible storage",
  "Google Drive",
]);

const featuredIntegrations = MARKETING_INTEGRATIONS.filter((integration) =>
  featuredIntegrationNames.has(integration.name),
);

export default function ProductPage() {
  return (
    <main className="product-page" id="main-content">
      <section className="product-hero">
        <div className="site-container product-hero-inner">
          <header className="product-hero-copy">
            <p className="eyebrow">Product overview</p>
            <h1>Move data from first connection to useful output.</h1>
            <p className="product-hero-lede">
              Core brings source connections, pipelines, data quality, storage,
              catalog and retrieval into one operational view.
            </p>
            <div className="product-hero-actions">
              <a
                className="button button-dark"
                href={dashboardHref("/api/auth/register")}
              >
                Get started
                <ArrowRight aria-hidden="true" size={16} />
              </a>
              <Link className="button product-button-secondary" href="/docs">
                Explore documentation
              </Link>
            </div>
          </header>

          <figure
            aria-labelledby="product-lifecycle-title"
            className="product-lifecycle"
          >
            <figcaption className="product-lifecycle-caption">
              <span id="product-lifecycle-title">The data lifecycle</span>
              <span>From source to useful output</span>
            </figcaption>
            <ol aria-label="Core data lifecycle" className="product-stage-list">
              {lifecycleStages.map((stage, index) => (
                <li className="product-stage" key={stage.title}>
                  {index < lifecycleStages.length - 1 && (
                    <span aria-hidden="true" className="product-stage-link">
                      <span className="product-stage-particle" />
                    </span>
                  )}
                  <span className="product-stage-node">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h2>{stage.title}</h2>
                  <p>{stage.description}</p>
                </li>
              ))}
            </ol>
            <ul
              aria-label="Platform foundations"
              className="product-foundations"
            >
              {platformFoundations.map((foundation) => (
                <li key={foundation}>
                  <Check aria-hidden="true" size={15} />
                  {foundation}
                </li>
              ))}
            </ul>
          </figure>
        </div>
      </section>

      <section
        aria-labelledby="product-architecture-title"
        className="product-architecture"
        id="architecture"
      >
        <div className="site-container">
          <header className="product-section-heading product-section-heading-left">
            <p className="eyebrow">How the platform fits together</p>
            <h2 id="product-architecture-title">
              Follow the handoffs, not just the boxes.
            </h2>
            <p>
              Select a subsystem to see its role and the parts it connects.
              This view reflects the product boundaries behind the workflow.
            </p>
          </header>
          <ProductArchitectureExplorer />
        </div>
      </section>

      <section
        aria-labelledby="product-capabilities-title"
        className="product-capabilities"
      >
        <div className="site-container">
          <header className="product-section-heading">
            <p className="eyebrow">One connected platform</p>
            <h2 id="product-capabilities-title">
              A clearer view of everyday data work.
            </h2>
            <p>
              Open a capability to see the workflows and tools it brings
              together.
            </p>
          </header>

          <div className="product-capability-list">
            {productCapabilities.map(({ Icon, ...capability }, index) => (
              <details
                className="product-capability"
                key={capability.title}
                open={index === 0}
              >
                <summary>
                  <Icon aria-hidden="true" size={21} strokeWidth={1.7} />
                  <span className="product-capability-heading">
                    <span>{capability.layer}</span>
                    <strong>{capability.title}</strong>
                  </span>
                  <span aria-hidden="true" className="product-capability-toggle" />
                </summary>
                <div className="product-capability-content">
                  <p>{capability.description}</p>
                  <ul>
                    {capability.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="product-planes-title"
        className="product-platform-planes"
      >
        <div className="site-container">
          <header className="product-section-heading product-section-heading-left">
            <p className="eyebrow">Platform architecture</p>
            <h2 id="product-planes-title">Three planes. One operating model.</h2>
            <p>
              Configuration, execution and data have distinct responsibilities
              while staying connected through the platform.
            </p>
          </header>

          <ol className="product-plane-list">
            {architecturePlanes.map((plane) => (
              <li className="product-plane" key={plane.name}>
                <div className="product-plane-heading">
                  <span aria-hidden="true" className="product-plane-marker" />
                  <h3>{plane.name}</h3>
                </div>
                <p>{plane.description}</p>
                <ul aria-label={`${plane.name} components`}>
                  {plane.components.map((component) => (
                    <li key={component}>{component}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        aria-labelledby="product-use-cases-title"
        className="product-use-cases"
      >
        <div className="site-container">
          <header className="product-section-heading">
            <p className="eyebrow">Where it helps</p>
            <h2 id="product-use-cases-title">Built around practical work.</h2>
          </header>
          <div className="product-use-case-list">
            {productUseCases.map((useCase) => (
              <article className="product-use-case" key={useCase.title}>
                <h3>{useCase.title}</h3>
                <p>{useCase.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="product-integrations-title"
        className="product-integrations"
      >
        <div className="site-container">
          <div className="product-integrations-heading">
            <div>
              <p className="eyebrow">Connect your ecosystem</p>
              <h2 id="product-integrations-title">
                Start with the systems you already use.
              </h2>
            </div>
            <Link className="text-link" href="/#integrations">
              Browse integrations
              <ArrowRight aria-hidden="true" size={16} />
            </Link>
          </div>

          <ul className="product-integration-list">
            {featuredIntegrations.map((integration) => (
              <li key={integration.name}>
                <ConnectorLogo name={integration.name} />
                <span className="product-integration-copy">
                  <strong>{integration.name}</strong>
                  <span>{integration.status}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        aria-labelledby="product-security-title"
        className="product-security"
      >
        <div className="site-container product-security-inner">
          <div className="product-security-intro">
            <p className="eyebrow">Security boundaries</p>
            <h2 id="product-security-title">
              Describe the controls that exist. Nothing borrowed.
            </h2>
            <p>
              Review the current implementation and its limits before
              evaluating Core for sensitive workloads.
            </p>
            <Link className="text-link" href="/security">
              Read the security overview
              <ArrowRight aria-hidden="true" size={16} />
            </Link>
          </div>
          <ul className="product-security-practices">
            {securityPractices.map((practice) => (
              <li key={practice.title}>
                <h3>{practice.title}</h3>
                <p>{practice.description}</p>
              </li>
            ))}
          </ul>
          <p className="product-security-note">
            No certification, independent audit, service-level commitment or
            production-readiness claim is made here.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="product-preview-title"
        className="product-preview"
      >
        <div className="site-container">
          <div className="product-preview-heading">
            <div>
              <p className="eyebrow">Workspace preview</p>
              <h2 id="product-preview-title">A closer look at the workspace.</h2>
            </div>
            <p>
              An illustrative view of the dashboard, shown with demonstration
              data.
            </p>
          </div>
          <figure className="product-preview-figure">
            <div className="product-preview-frame">
              <Image
                alt="Illustrative Core dashboard showing an overview with sample workspace data"
                fill
                priority={false}
                sizes="(max-width: 760px) 100vw, 1120px"
                src="/previews/demo-dashboard.png"
              />
            </div>
            <figcaption>
              Demonstration workspace and sample data; not a live workspace.
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="product-next-step">
        <div className="site-container product-next-step-inner">
          <div>
            <p className="eyebrow">Keep exploring</p>
            <h2>See how Core fits your data work.</h2>
            <p>
              Review the product documentation or create an account to continue.
            </p>
          </div>
          <div className="product-next-step-actions">
            <Link className="button button-light" href="/docs">
              Read the documentation
            </Link>
            <a
              className="product-next-step-link"
              href={dashboardHref("/api/auth/register")}
            >
              Create an account
              <ArrowRight aria-hidden="true" size={16} />
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
