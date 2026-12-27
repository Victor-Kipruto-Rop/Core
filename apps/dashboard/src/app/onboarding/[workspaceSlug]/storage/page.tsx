import type { Metadata } from "next";
import { OnboardingResourceShell } from "@/features/onboarding/onboarding-resource-shell";
import { StoragePage } from "@/features/storage/storage-page";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Configure a destination",
  robots: { index: false, follow: false },
};

export default async function OnboardingStoragePage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  await requireDashboardSession(
    `/onboarding/${encodeURIComponent(workspaceSlug)}/storage`,
  );

  return (
    <OnboardingResourceShell slug={workspaceSlug}>
      <StoragePage workspaceSlug={workspaceSlug} />
    </OnboardingResourceShell>
  );
}
