import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Platform infrastructure" };

export default async function PlatformInfrastructure({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return (
    <MonitoringPage section="infrastructure" workspaceSlug={workspaceSlug} />
  );
}
