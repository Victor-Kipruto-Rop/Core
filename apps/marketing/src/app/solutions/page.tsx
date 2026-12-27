import { PageHeading } from "@/components/page-heading";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Solutions",
  "See how data platform teams, analytics engineers and application builders can use Core.",
  "/solutions",
);

const audiences = [
  {
    title: "Data platform teams",
    body: "Bring connectors, pipeline execution, monitoring and operational history into a shared platform experience.",
    outcomes: [
      "Standardize how teams connect sources",
      "See run state and operational context",
      "Keep workspace access explicit",
    ],
  },
  {
    title: "Analytics engineers",
    body: "Move from ingestion through quality checks and versioned datasets with lineage and reviewable outcomes.",
    outcomes: [
      "Trace dataset provenance",
      "Inspect quality and quarantined records",
      "Share catalog context with collaborators",
    ],
  },
  {
    title: "Product and AI builders",
    body: "Use authorized, indexed content as a foundation for grounded retrieval and data-backed experiences.",
    outcomes: [
      "Build workspace-scoped knowledge bases",
      "Retrieve relevant evidence with citations",
      "Keep access checks in the service layer",
    ],
  },
];

export default function SolutionsPage() {
  return (
    <main id="main-content">
      <section className="page-hero">
        <div className="site-container">
          <PageHeading
            description="Different teams, one shared need: understand where data comes from, how it changes and whether it is ready to use."
            eyebrow="Solutions"
            title="Built around the work your team already does."
          />
        </div>
      </section>
      <section className="content-section">
        <div className="site-container content-grid">
          {audiences.map((audience) => (
            <article className="content-block" key={audience.title}>
              <h2>{audience.title}</h2>
              <p>{audience.body}</p>
              <ul>
                {audience.outcomes.map((outcome) => (
                  <li key={outcome}>{outcome}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
      <section className="site-container content-section">
        <div className="notice-panel">
          <h2>Start with your workflow, not a borrowed case study.</h2>
          <p>
            Core is being built as a unified data platform. We do not publish
            customer logos, outcomes or case studies without verified
            permission.
          </p>
        </div>
      </section>
    </main>
  );
}
