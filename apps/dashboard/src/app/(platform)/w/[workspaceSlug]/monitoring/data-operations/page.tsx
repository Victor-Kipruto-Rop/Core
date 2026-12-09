import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Data operations" };

export default async function WorkspaceDataOperations({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return (
    <MonitoringPage section="data-operations" workspaceSlug={workspaceSlug} />
  );
}
