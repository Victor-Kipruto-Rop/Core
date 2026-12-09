import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Traces" };

export default async function WorkspaceMonitoringTraces({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <MonitoringPage section="traces" workspaceSlug={workspaceSlug} />;
}
