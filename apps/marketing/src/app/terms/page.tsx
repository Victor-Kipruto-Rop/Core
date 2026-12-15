import { PageHeading } from "@/components/page-heading";
import { pageMetadata } from "@/lib/site";

export const metadata = {
  ...pageMetadata(
    "Terms of service",
    "Core terms of service have not been approved or published. Review the current publication status.",
    "/terms",
  ),
  robots: { index: false, follow: false },
};

export default function TermsPage() {
  return (
    <main id="main-content">
      <section className="page-hero">
        <div className="site-container">
          <PageHeading
            description="The terms that govern a service must be reviewed and published before users are asked to accept them."
            eyebrow="Terms"
            title="Terms of service are not published."
          />
        </div>
      </section>
      <section className="site-container content-section">
        <div className="notice-panel notice-panel-warning">
          <h2>Publication is pending review.</h2>
          <p>
            No approved terms, effective date or authoritative published version
            is available. This page is a publication-status notice, not an
            agreement and not a request for acceptance.
          </p>
        </div>
      </section>
    </main>
  );
}
