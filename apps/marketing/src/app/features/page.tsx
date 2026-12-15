import { PageHeading } from "@/components/page-heading";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Features",
  "Explore the data ingestion, pipeline, quality, catalog, monitoring and retrieval capabilities in Core.",
  "/features",
);

const features = [
  {
    title: "Source connectivity",
    body: "Bring data in from relational and document databases, files, APIs, S3-compatible storage, RSS and webhooks.",
  },
  {
    title: "Pipeline operations",
    body: "Create and run workflows, inspect run history, retry or cancel work and track scheduled execution.",
  },
  {
    title: "Processing and quality",
    body: "Transform records into versioned datasets, apply quality rules and keep quarantined data available for investigation.",
  },
  {
    title: "Catalog and lineage",
    body: "Search datasets and metadata, inspect profiles and versions, and follow provenance across data workflows.",
  },
  {
    title: "Monitoring and notifications",
    body: "Review service and workspace signals, manage alert rules and follow notification activity.",
  },
  {
    title: "Grounded retrieval",
    body: "Index authorized content, retrieve relevant evidence and present answers with source citations.",
  },
];

export default function FeaturesPage() {
  return (
    <main id="main-content">
      <section className="page-hero">
        <div className="site-container">
          <PageHeading
            description="Purpose-built capabilities for the connected work of collecting, transforming, governing and using data."
            eyebrow="Features"
            title="The pieces of a reliable data workflow."
          />
        </div>
      </section>
      <section className="content-section">
        <div className="site-container content-grid">
          {features.map((feature) => (
            <article className="content-block" key={feature.title}>
              <h2>{feature.title}</h2>
              <p>{feature.body}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="site-container content-section">
        <div className="notice-panel">
          <h2>Availability depends on the configured deployment.</h2>
          <p>
            External providers, credentials and infrastructure are deployment
            specific. Feature descriptions do not imply that a provider account
            or production service has been configured.
          </p>
        </div>
      </section>
    </main>
  );
}
