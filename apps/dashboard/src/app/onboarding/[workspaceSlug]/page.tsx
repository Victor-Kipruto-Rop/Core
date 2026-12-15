import type { Metadata } from "next";
import { WorkspaceOnboarding } from "@/features/workspaces/workspace-onboarding";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Workspace setup",
  robots: { index: false, follow: false },
};

export default async function WorkspaceOnboardingPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  await requireDashboardSession(
    `/onboarding/${encodeURIComponent(workspaceSlug)}`,
  );

  return <WorkspaceOnboarding slug={workspaceSlug} />;
}
