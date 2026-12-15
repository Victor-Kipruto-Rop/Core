import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "@/components/branding/brand-logo";
import { WorkspaceCreateForm } from "@/features/workspaces/workspace-create-form";
import { BRAND } from "@/lib/branding/brand-config";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export default async function CreateWorkspacePage() {
  await requireDashboardSession("/workspaces/new");

  return (
    <main className="entry-page" id="main-content">
      <section className="workspace-picker-card">
        <div className="entry-brand">
          <span className="brand-mark">
            <BrandLogo aria-hidden="true" />
          </span>
          <span>{BRAND.name}</span>
        </div>
        <p className="eyebrow">Workspace setup</p>
        <h1>Create a workspace</h1>
        <p className="entry-description">
          Workspaces isolate platform metadata and access.
        </p>
        <WorkspaceCreateForm />
        <Link className="entry-secondary-link" href="/">
          <ArrowLeft aria-hidden="true" size={14} /> Back to workspaces
        </Link>
        <nav aria-label="Legal information" className="workspace-legal-links">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </section>
    </main>
  );
}
