import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Pricing",
  "Approved plan names, prices, usage limits and billing terms are not published yet. We will share them when they are confirmed.",
  "/pricing",
);

export default function PricingPage() {
  return (
    <main className="pricing-page" id="main-content">
      <section aria-labelledby="pricing-title" className="pricing-hero">
        <div className="site-container pricing-hero-inner pricing-hero-inner-single">
          <div className="pricing-hero-copy">
            <p className="pricing-eyebrow">Pricing</p>
            <h1 id="pricing-title">Pricing details are coming soon.</h1>
            <p>
              Approved plan names, prices, usage limits and billing terms are
              not published yet. We will share them when they are confirmed.
            </p>
            <div className="pricing-hero-actions">
              <Link className="button button-dark" href="/contact">
                Check contact options
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
