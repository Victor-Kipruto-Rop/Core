import type { Metadata } from "next";
import { DataSourcesPage } from "@/features/data-sources/data-sources-page";
import { OnboardingResourceShell } from "@/features/onboarding/onboarding-resource-shell";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Connect a data source",
  robots: { index: false, follow: false },
};

export default async function OnboardingDataSourcesPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  await requireDashboardSession(
    `/onboarding/${encodeURIComponent(workspaceSlug)}/data-sources`,
  );

  return (
    <OnboardingResourceShell slug={workspaceSlug}>
      <DataSourcesPage workspaceSlug={workspaceSlug} />
    </OnboardingResourceShell>
  );
}
