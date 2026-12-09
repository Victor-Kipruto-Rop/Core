import type { Metadata } from "next";
import { KnowledgeBasesPage } from "@/features/knowledge/knowledge-bases-page";

export const metadata: Metadata = { title: "Knowledge bases" };

export default async function KnowledgeBases({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <KnowledgeBasesPage workspaceSlug={workspaceSlug} />;
}
