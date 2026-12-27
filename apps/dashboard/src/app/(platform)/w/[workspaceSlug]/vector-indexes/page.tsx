import type { Metadata } from "next";
import { VectorIndexesPage } from "@/features/knowledge/vector-indexes-page";

export const metadata: Metadata = { title: "Vector indexes" };

export default async function WorkspaceVectorIndexes({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <VectorIndexesPage workspaceSlug={workspaceSlug} />;
}
