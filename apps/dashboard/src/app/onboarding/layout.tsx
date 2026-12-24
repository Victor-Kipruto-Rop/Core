import { requireDashboardSession } from "@/lib/auth/server-route-guard";
import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/branding/brand-logo";
import { VerifiedWorkspaceEntry } from "@/features/workspaces/verified-workspace-entry";
import "./onboarding-entry.css";

export const metadata: Metadata = {
  title: "Workspace onboarding",
  robots: { index: false, follow: false },
};

export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireDashboardSession("/onboarding");
  return (
    <VerifiedWorkspaceEntry>
      <div className="onboarding-entry">
        <header className="onboarding-entry-header">
          <Link
            href="/"
            className="onboarding-entry-brand"
            aria-label="Core workspace home"
          >
            <BrandLogo aria-hidden="true" />
            <span>Core</span>
          </Link>
          <span>Workspace setup</span>
        </header>
        {children}
        <footer className="onboarding-entry-footer">
          <p>Core Data Platform</p>
          <nav aria-label="Legal information">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </footer>
      </div>
    </VerifiedWorkspaceEntry>
  );
}
