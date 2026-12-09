import type { Metadata } from "next";
import { DatasetDetailsPage } from "@/features/datasets/dataset-details-page";

export const metadata: Metadata = { title: "Dataset details" };

export default async function DatasetDetails({
  params,
}: {
  params: Promise<{ workspaceSlug: string; datasetId: string }>;
}) {
  const { workspaceSlug, datasetId } = await params;
  return (
    <DatasetDetailsPage datasetId={datasetId} workspaceSlug={workspaceSlug} />
  );
}
