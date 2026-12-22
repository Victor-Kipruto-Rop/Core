import type { Metadata } from "next";
import { LineagePage } from "@/features/datasets/lineage-page";

export const metadata: Metadata = { title: "Data lineage" };

export default async function WorkspaceLineage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <LineagePage workspaceSlug={workspaceSlug} />;
}
