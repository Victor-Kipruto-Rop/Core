import type { Metadata } from "next";
import { RAGWorkspacePage } from "@/features/rag/rag-workspace-page";

export const metadata: Metadata = { title: "Ask your knowledge base" };

export default async function RAGPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <RAGWorkspacePage workspaceSlug={workspaceSlug} />;
}
