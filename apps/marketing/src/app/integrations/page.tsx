import { PageHeading } from "@/components/page-heading";
import { IntegrationDirectory } from "@/components/integration-directory";
import { MARKETING_INTEGRATIONS } from "@/lib/integrations";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Integrations",
  "Browse Core's supported database, file, API, object storage and event integrations.",
  "/integrations",
);

export default function IntegrationsPage() {
  return (
    <main id="main-content">
      <section className="page-hero">
        <div className="site-container">
          <PageHeading
            description="Start with the systems your data already lives in. Browse the connector types currently implemented in Core."
            eyebrow="Integrations"
            title="Connect the sources behind your work."
          />
        </div>
      </section>
      <div className="site-container">
        <IntegrationDirectory integrations={MARKETING_INTEGRATIONS} />
        <p className="form-note">
          Some connectors require provider credentials configured for your
          deployment.
        </p>
      </div>
    </main>
  );
}
