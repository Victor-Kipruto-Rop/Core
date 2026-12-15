import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Brain,
  Cloud,
  Code2,
  FileCheck,
  GitBranch,
  HardDrive,
  Layers,
  Network,
  Search,
  ShieldCheck,
} from "lucide-react";
import { ConnectorLogo } from "@/components/connector-logo";
import { DataFlowVisualization } from "@/components/data-flow-visualization";
import {
  HomeIntegrationGrid,
  HomeProductPreview,
  HomeSecurityGrid,
  HomeWorkflow,
} from "@/components/home-interactions";
import { MARKETING_INTEGRATIONS } from "@/lib/integrations";
import { dashboardHref } from "@/lib/site";
import type { Integration } from "@/lib/integrations";

const architectureStages = [
  "Data sources",
  "Connector engine",
  "Data ingestion",
  "Pipeline orchestration",
  "Processing and validation",
  "Storage and warehouses",
  "Analytics, applications and AI",
];

const productPillars = [
  {
    title: "Connect",
    description:
      "Bring data together from databases, APIs, files, cloud platforms and streaming systems.",
  },
  {
    title: "Process",
    description:
      "Build automated pipelines to clean, transform, validate and enrich data.",
  },
  {
    title: "Deliver",
    description:
      "Deliver reliable datasets to warehouses, applications, analytics platforms and AI systems.",
  },
];

const capabilities = [
  {
    title: "Data integration",
    Icon: Network,
    status: "Available",
    description:
      "Bring supported databases, APIs, files and storage sources into managed workflows.",
    details: [
      "PostgreSQL, MySQL and MongoDB",
      "REST and GraphQL APIs",
      "Supported file formats, S3-compatible storage and Google Drive",
      "RSS and inbound webhook ingestion",
    ],
  },
  {
    title: "Pipeline development",
    Icon: GitBranch,
    status: "Available",
    description:
      "Configure, review and run data workflows in a visual pipeline builder.",
    details: [
      "Configure source, processing, validation and output stages",
      "Review pipeline configuration and execution history",
      "Run workflows manually or through supported triggers",
    ],
  },
  {
    title: "Workflow orchestration",
    Icon: Activity,
    status: "Available",
    description:
      "Schedule and trigger workflows, inspect runs and recover from execution failures.",
    details: [
      "Scheduled and event-triggered runs",
      "Workflow dependencies and retries",
      "Checkpoint recovery and execution history",
    ],
  },
  {
    title: "Data processing",
    Icon: Layers,
    status: "Available",
    description:
      "Clean and shape records before publishing reliable datasets.",
    details: [
      "Normalize and deduplicate records",
      "Combine, aggregate and transform datasets",
      "Publish processed outputs for downstream workflows",
    ],
  },
  {
    title: "Data quality",
    Icon: FileCheck,
    status: "Available",
    description:
      "Validate incoming data and review rejected records with clear quality signals.",
    details: [
      "Schema and custom validation rules",
      "Data profiling and quality checks",
      "Quarantined records and validation results",
    ],
  },
  {
    title: "Storage and warehouses",
    Icon: HardDrive,
    status: "Coming Soon",
    description:
      "Object-storage and dataset workflows are supported; warehouse destinations are not listed as supported.",
    details: [
      "Versioned datasets and supported object storage are available",
      "Warehouse connector availability has not been published",
    ],
  },
  {
    title: "Data catalog and lineage",
    Icon: Search,
    status: "Available",
    description: "Explore datasets, metadata, classification and data lineage.",
    details: [
      "Dataset discovery and schema exploration",
      "Metadata and classification review",
      "Lineage and impact analysis",
    ],
  },
  {
    title: "Cloud infrastructure",
    Icon: Cloud,
    status: "Coming Soon",
    description:
      "Public cloud execution and self-hosted deployment options have not been published.",
    details: [
      "Deployment models are being evaluated",
      "No cloud execution or self-hosted option is currently listed as available",
    ],
  },
  {
    title: "Monitoring and observability",
    Icon: Activity,
    status: "Available",
    description: "Track pipeline health, execution state and operational signals.",
    details: [
      "Execution metrics and pipeline status",
      "Operational logs and alerts",
      "Data-quality results",
    ],
  },
  {
    title: "AI and RAG",
    Icon: Brain,
    status: "Available",
    description:
      "Build document-ingestion, embedding and source-backed retrieval workflows.",
    details: [
      "Document ingestion and processing",
      "Embedding generation and indexing",
      "Vector and hybrid retrieval with citations",
    ],
  },
  {
    title: "Security and governance",
    Icon: ShieldCheck,
    status: "Available",
    description:
      "Apply workspace access controls, credential safeguards and audit practices.",
    details: [
      "Server-side workspace authorization",
      "Credential isolation and connector request controls",
      "Audit logging and data access safeguards",
    ],
  },
  {
    title: "Developer tools",
    Icon: Code2,
    status: "Available",
    description:
      "Use the Core API and supported webhook workflows to integrate with data operations.",
    details: [
      "REST API",
      "Inbound webhooks",
      "API reference and current integration documentation",
    ],
  },
];

const solutions = [
  {
    title: "Data engineering",
    status: "Available",
    description:
      "Connect sources, shape pipelines and publish versioned outputs from a consistent workflow.",
  },
  {
    title: "Business intelligence",
    status: "Available",
    description:
      "Prepare analytics-ready datasets and automate repeatable reporting inputs.",
  },
  {
    title: "Data integration",
    status: "Available",
    description:
      "Bring supported databases, APIs, files and storage sources into managed workflows.",
  },
  {
    title: "Real-time processing",
    status: "Coming Soon",
    description:
      "Inbound webhooks support event-triggered ingestion; continuous streaming services are not listed as supported.",
  },
  {
    title: "Cloud data infrastructure",
    status: "Coming Soon",
    description:
      "Public cloud execution and deployment options have not been published.",
  },
  {
    title: "Data quality and governance",
    status: "Available",
    description:
      "Validate datasets, review quality signals and trace data through its lifecycle.",
  },
  {
    title: "AI and knowledge infrastructure",
    status: "Available",
    description:
      "Ingest documents, build searchable knowledge and retrieve source-backed information.",
  },
  {
    title: "Enterprise operations",
    status: "Available",
    description:
      "Coordinate project workflows and review operational activity in one platform.",
  },
];

const questions = [
  {
    question: "What is Core?",
    answer:
      "Core brings data integration, pipeline orchestration, processing, storage and retrieval workflows together in one platform.",
  },
  {
    question: "Which data sources can I connect?",
    answer:
      "The current supported catalog includes PostgreSQL, MySQL, MongoDB, REST and GraphQL APIs, common file formats, S3-compatible storage, Google Drive, RSS and inbound webhooks.",
  },
  {
    question: "Can I build pipelines without writing code?",
    answer:
      "Core includes a visual pipeline builder for configuring workflow stages. Some transformations and integrations may still require technical configuration.",
  },
  {
    question: "Does Core support Python and SQL transformations?",
    answer:
      "The public feature list does not publish a complete Python or SQL runtime matrix. Check the documentation for currently supported processing stages.",
  },
  {
    question: "Does Core support real-time data processing?",
    answer:
      "Inbound webhooks support event-triggered ingestion. Broader streaming connector availability is not included in the current supported connector catalog.",
  },
  {
    question: "Can I run Core in my cloud or on my own servers?",
    answer:
      "Public hosting and deployment options have not been published. This page will be updated when supported deployment models are confirmed.",
  },
  {
    question: "Can I build RAG pipelines with Core?",
    answer:
      "Core supports document ingestion, embedding and source-backed retrieval workflows. Consult the documentation for current provider and configuration details.",
  },
  {
    question: "Who is Core designed for?",
    answer:
      "Core is designed for data engineers, developers, operations teams and organizations that need to connect, process and deliver data from one platform.",
  },
  {
    question: "How does Core handle data security?",
    answer:
      "Protected operations use server-side authorization, workspace access checks, credential isolation and connector request restrictions. Confirm current controls on the security page.",
  },
  {
    question: "How do I get started?",
    answer:
      "Create a workspace through the dashboard, choose a supported source, configure a pipeline and review the execution. Documentation provides current setup guidance.",
  },
];

export function HeroSection() {
  return (
    <section aria-labelledby="home-hero-heading" className="home-hero" id="hero">
      <div aria-hidden="true" className="home-hero-grid" />
      <div className="home-container home-hero-content">
        <div className="home-hero-copy">
          <p className="home-hero-label">
            <span aria-hidden="true" />
            Unified data engineering platform
          </p>
          <h1 id="home-hero-heading">
            Your entire data infrastructure. One platform.
          </h1>
          <p>
            Connect, ingest, transform, orchestrate and deliver data across
            your environment with one unified data engineering platform.
          </p>
          <div className="home-hero-actions">
            <a
              className="home-button home-button-primary"
              href={dashboardHref("/api/auth/register")}
            >
              Get started <ArrowRight aria-hidden="true" size={16} />
            </a>
            <Link className="home-button home-button-secondary" href="/product">
              Explore the platform
            </Link>
          </div>
        </div>
        <DataFlowVisualization />
      </div>
    </section>
  );
}

export function IntegrationLogoStrip() {
  return (
    <section
      aria-label="Supported integrations"
      className="home-logo-strip"
    >
      <div className="home-container">
        <p>Supported integrations</p>
        <ul>
          {MARKETING_INTEGRATIONS.slice(0, 8).map((integration) => (
            <li key={integration.name}>
              <ConnectorLogo name={integration.name} />
              <span>{integration.name}</span>
              <small>{integration.status}</small>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function ProductOverviewSection() {
  return (
    <section
      aria-labelledby="home-product-heading"
      className="home-section home-product-section"
      id="product"
    >
      <div className="home-container">
        <div className="home-section-heading home-product-heading">
          <p className="home-eyebrow">Product</p>
          <h2 id="home-product-heading">
            One platform for the full data lifecycle.
          </h2>
          <p>
            Core brings data integration, pipeline orchestration,
            transformation, storage, governance and infrastructure management
            together in a single platform.
          </p>
        </div>
        <div className="home-architecture">
          <h3>Platform architecture</h3>
          <ol aria-label="Core data platform architecture">
            {architectureStages.map((stage, index) => (
              <li key={stage}>
                <span aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <strong>{stage}</strong>
              </li>
            ))}
          </ol>
        </div>
        <div className="home-product-pillars">
          {productPillars.map(({ description, title }) => (
            <article key={title}>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function CapabilitiesSection() {
  return (
    <section
      aria-labelledby="home-capabilities-heading"
      className="home-section home-capabilities-section"
      id="features"
    >
      <div className="home-container">
        <div className="home-section-heading home-capabilities-heading">
          <div>
            <p className="home-eyebrow">Features</p>
            <h2 id="home-capabilities-heading">
              Everything you need to build reliable data infrastructure.
            </h2>
          </div>
        </div>
        <div className="home-capability-grid">
          {capabilities.map(({ description, details, Icon, status, title }) => {
            const statusClass =
              status === "Coming Soon" ? "coming-soon" : "available";
            return (
              <article className="home-capability-card" key={title}>
                <span aria-hidden="true" className="home-capability-icon">
                  <Icon size={18} strokeWidth={1.7} />
                </span>
                <div className="home-capability-content">
                  <div className="home-capability-title-row">
                    <h3>{title}</h3>
                    <span className={`home-feature-status is-${statusClass}`}>
                      {status}
                    </span>
                  </div>
                  <p>{description}</p>
                  <details>
                    <summary>View capabilities</summary>
                    <ul>
                      {details.map((detail) => (
                        <li key={detail}>{detail}</li>
                      ))}
                    </ul>
                  </details>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function SolutionsSection() {
  return (
    <section
      aria-labelledby="home-solutions-heading"
      className="home-section home-solutions-section"
      id="solutions"
    >
      <div className="home-container">
        <div className="home-section-heading home-solutions-heading">
          <p className="home-eyebrow">Solutions</p>
          <h2 id="home-solutions-heading">Built for every data-driven team.</h2>
          <p>
            Keep engineering, operations and data use connected across one
            lifecycle.
          </p>
        </div>
        <div className="home-solutions-grid">
          {solutions.map(({ description, status, title }) => {
            const statusClass =
              status === "Coming Soon" ? "coming-soon" : "available";
            return (
              <article className="home-solutions-item" key={title}>
                <div className="home-solutions-title-row">
                  <h3>{title}</h3>
                  <span className={`home-feature-status is-${statusClass}`}>
                    {status}
                  </span>
                </div>
                <p>{description}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function IntegrationsSection({
  integrations,
}: {
  integrations: Integration[];
}) {
  return (
    <section
      aria-labelledby="home-integrations-heading"
      className="home-section home-integrations-section"
      id="integrations"
    >
      <div className="home-container">
        <HomeIntegrationGrid integrations={integrations} />
      </div>
    </section>
  );
}

export function HowItWorksSection() {
  return <HomeWorkflow />;
}

export function DeploymentSection() {
  return (
    <section
      aria-labelledby="home-deployment-heading"
      className="home-section home-deployment-section"
      id="deployment"
    >
      <div className="home-container">
        <div className="home-section-heading home-deployment-heading">
          <p className="home-eyebrow">Deployment</p>
          <h2 id="home-deployment-heading">
            Run Core wherever your data lives.
          </h2>
          <p>
            Supported deployment models are still being finalized. Public
            options below describe the intended direction, not a deployed offering.
          </p>
        </div>
        <div className="home-deployment-grid">
          {[
            ["Core Cloud", "Core-managed infrastructure and execution environments."],
            ["Bring Your Own Cloud", "Connect existing cloud accounts and authorized resources."],
            ["Self-hosted", "Deploy execution on private infrastructure you control."],
          ].map(([title, description]) => (
            <article key={title}>
              <span>Planned</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ProductPreviewSection() {
  return (
    <section
      aria-labelledby="home-preview-heading"
      className="home-section home-dashboard-preview-section"
      id="platform-preview"
    >
      <div className="home-container">
        <div className="home-section-heading home-dashboard-preview-heading">
          <p className="home-eyebrow">Illustrative product view</p>
          <h2 id="home-preview-heading">
            A clearer view of your data operations.
          </h2>
          <p>
            This dashboard image comes from Core&apos;s local demonstration and
            contains sample data, not live customer activity.
          </p>
        </div>
        <HomeProductPreview />
      </div>
    </section>
  );
}

export function SecuritySection() {
  return (
    <section
      aria-labelledby="home-security-heading"
      className="home-section home-security-section"
      id="security"
    >
      <div className="home-container">
        <div className="home-section-heading home-security-heading">
          <p className="home-eyebrow">Security and reliability</p>
          <h2 id="home-security-heading">
            Built for secure and dependable data operations.
          </h2>
          <p>
            Security is part of the platform boundary. Here are controls
            implemented today.
          </p>
          <Link className="home-section-link" href="/security">
            Read the security overview
            <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </div>
        <HomeSecurityGrid />
      </div>
    </section>
  );
}

export function FAQSection() {
  return (
    <section
      aria-labelledby="home-faq-heading"
      className="home-section home-faq-section"
      id="faq"
    >
      <div className="home-container home-faq-layout">
        <div className="home-section-heading">
          <p className="home-eyebrow">FAQ</p>
          <h2 id="home-faq-heading">Frequently asked questions.</h2>
        </div>
        <div className="home-faq-list">
          {questions.map(({ answer, question }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCTASection() {
  return (
    <section aria-labelledby="home-cta-heading" className="home-cta-section">
      <div className="home-container home-cta-content">
        <div>
          <p className="home-eyebrow">Core</p>
          <h2 id="home-cta-heading">Build better data infrastructure.</h2>
          <p>
            Connect your data, automate your pipelines and manage your data
            lifecycle from one unified platform.
          </p>
        </div>
        <div className="home-cta-actions">
          <a
            className="home-button home-button-primary"
            href={dashboardHref("/api/auth/register")}
          >
            Get started with Core
            <ArrowRight aria-hidden="true" size={16} />
          </a>
          <Link className="home-button home-button-secondary" href="/docs">
            Explore documentation
          </Link>
        </div>
      </div>
    </section>
  );
}
