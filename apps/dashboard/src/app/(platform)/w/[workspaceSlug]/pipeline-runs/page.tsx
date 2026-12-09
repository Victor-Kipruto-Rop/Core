import type { Metadata } from "next";
import { PipelineRunsPage } from "@/features/pipeline-runs/pipeline-runs-page";

export const metadata: Metadata = { title: "Pipeline runs" };

export default async function PipelineRuns({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <PipelineRunsPage workspaceSlug={workspaceSlug} />;
}
