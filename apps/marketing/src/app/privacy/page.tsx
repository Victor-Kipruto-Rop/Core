import { PageHeading } from "@/components/page-heading";
import { pageMetadata } from "@/lib/site";

export const metadata = {
  ...pageMetadata(
    "Privacy policy",
    "The Core privacy policy has not been approved or published. Review the current publication status.",
    "/privacy",
  ),
  robots: { index: false, follow: false },
};

export default function PrivacyPage() {
  return (
    <main id="main-content">
      <section className="page-hero">
        <div className="site-container">
          <PageHeading
            description="Privacy information should be accurate, approved and specific to the service that is actually operated."
            eyebrow="Privacy"
            title="The privacy policy is not published."
          />
        </div>
      </section>
      <section className="site-container content-section">
        <div className="notice-panel notice-panel-warning">
          <h2>Publication is pending review.</h2>
          <p>
            The operator identity, service footprint, data practices and legal
            review are still being confirmed. No approved privacy policy or
            effective date is available. This page is a publication-status
            notice, not a privacy agreement.
          </p>
        </div>
      </section>
    </main>
  );
}
