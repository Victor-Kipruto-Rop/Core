import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Logs" };

export default async function WorkspaceMonitoringLogs({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <MonitoringPage section="logs" workspaceSlug={workspaceSlug} />;
}
