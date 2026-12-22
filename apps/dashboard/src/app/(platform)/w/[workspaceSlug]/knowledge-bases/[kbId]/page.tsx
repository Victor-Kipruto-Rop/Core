import type { Metadata } from "next";
import { KnowledgeBaseDetails } from "@/features/knowledge/knowledge-base-details";

export const metadata: Metadata = { title: "Knowledge base details" };

export default async function KnowledgeBase({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceSlug: string; kbId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { workspaceSlug, kbId } = await params;
  const { tab } = await searchParams;
  const initialTab =
    tab === "embeddings" || tab === "vector-index" || tab === "chunks"
      ? tab
      : "overview";
  return (
    <KnowledgeBaseDetails
      key={`${kbId}:${initialTab}`}
      workspaceSlug={workspaceSlug}
      kbId={kbId}
      initialTab={initialTab}
    />
  );
}
