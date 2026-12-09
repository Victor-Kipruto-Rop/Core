import type { Metadata } from "next";
import { PipelineRunDetailsPage } from "@/features/pipeline-runs/pipeline-run-details-page";

export const metadata: Metadata = { title: "Pipeline run details" };

export default async function PipelineRunDetails({
  params,
}: {
  params: Promise<{ workspaceSlug: string; runId: string }>;
}) {
  const { workspaceSlug, runId } = await params;
  return <PipelineRunDetailsPage runId={runId} workspaceSlug={workspaceSlug} />;
}
