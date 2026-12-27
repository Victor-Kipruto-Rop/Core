import type { Metadata } from "next";
import { EmbeddingsPage } from "@/features/knowledge/embeddings-page";
export const metadata: Metadata = { title: "Embeddings" };
export default async function WorkspaceEmbeddings({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <EmbeddingsPage workspaceSlug={workspaceSlug} />;
}
