import type { Metadata } from "next";
import { DatasetInventory } from "@/features/datasets/dataset-inventory";

export const metadata: Metadata = { title: "Datasets" };

export default async function Datasets({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <DatasetInventory workspaceSlug={workspaceSlug} />;
}
