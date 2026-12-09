import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Services" };

export default async function WorkspaceMonitoringServices({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <MonitoringPage section="services" workspaceSlug={workspaceSlug} />;
}
