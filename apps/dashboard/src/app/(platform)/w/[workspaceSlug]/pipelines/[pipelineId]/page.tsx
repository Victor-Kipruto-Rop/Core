import type { Metadata } from "next";
import { PipelineDetailsPage } from "@/features/pipelines/pipeline-details-page";

export const metadata: Metadata = { title: "Pipeline details" };

export default async function PipelineDetails({
  params,
}: {
  params: Promise<{ workspaceSlug: string; pipelineId: string }>;
}) {
  const { workspaceSlug, pipelineId } = await params;
  return (
    <PipelineDetailsPage
      pipelineId={pipelineId}
      workspaceSlug={workspaceSlug}
    />
  );
}
