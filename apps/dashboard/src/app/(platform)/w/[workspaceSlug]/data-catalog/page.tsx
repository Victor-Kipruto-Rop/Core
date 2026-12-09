import type { Metadata } from "next";
import { DatasetsPage } from "@/features/datasets/datasets-page";

export const metadata: Metadata = { title: "Data Catalog" };

export default async function DataCatalog({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <DatasetsPage workspaceSlug={workspaceSlug} catalogMode />;
}
