import type { Metadata } from "next";
import { OnboardingResourceShell } from "@/features/onboarding/onboarding-resource-shell";
import { PipelinesPage } from "@/features/pipelines/pipelines-page";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create a pipeline",
  robots: { index: false, follow: false },
};

export default async function OnboardingPipelinesPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  await requireDashboardSession(
    `/onboarding/${encodeURIComponent(workspaceSlug)}/pipelines`,
  );

  return (
    <OnboardingResourceShell slug={workspaceSlug}>
      <PipelinesPage workspaceSlug={workspaceSlug} />
    </OnboardingResourceShell>
  );
}
