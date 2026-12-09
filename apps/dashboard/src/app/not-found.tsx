import Link from "next/link";
import { BrandLogo } from "@/components/branding/brand-logo";

export default function NotFound() {
  return (
    <main className="entry-page" id="main-content">
      <section className="entry-card">
        <BrandLogo size={36} />
        <p className="eyebrow">Not found</p>
        <h1>This page isn’t available</h1>
        <p className="entry-description">
          The address may be incorrect, or this feature may not be implemented
          yet.
        </p>
        <Link className="button button-primary" href="/">
          Return to workspace selection
        </Link>
      </section>
    </main>
  );
}
