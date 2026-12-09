import type { Metadata } from "next";
import { KnowledgeBaseDetails } from "@/features/knowledge/knowledge-base-details";

export const metadata: Metadata = { title: "Knowledge base details" };

export default async function KnowledgeBase({
  params,
}: {
  params: Promise<{ workspaceSlug: string; kbId: string }>;
}) {
  const { workspaceSlug, kbId } = await params;
  return <KnowledgeBaseDetails workspaceSlug={workspaceSlug} kbId={kbId} />;
}
