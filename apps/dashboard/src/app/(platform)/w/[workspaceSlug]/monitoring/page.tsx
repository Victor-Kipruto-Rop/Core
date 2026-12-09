import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Monitoring" };

export default async function WorkspaceMonitoring({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <MonitoringPage section="monitoring" workspaceSlug={workspaceSlug} />;
}
