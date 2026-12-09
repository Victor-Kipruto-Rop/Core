import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Pipeline health" };

export default async function WorkspacePipelineMonitoring({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <MonitoringPage section="pipelines" workspaceSlug={workspaceSlug} />;
}
