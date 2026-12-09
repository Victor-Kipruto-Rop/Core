import type { Metadata } from "next";
import { DatasetsPage } from "@/features/datasets/datasets-page";

export const metadata: Metadata = { title: "Datasets" };

export default async function Datasets({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <DatasetsPage workspaceSlug={workspaceSlug} />;
}
