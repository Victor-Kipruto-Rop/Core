import type { Metadata } from "next";
import { DocumentsPage } from "@/features/knowledge/documents-page";

export const metadata: Metadata = { title: "Documents" };

export default async function WorkspaceDocuments({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <DocumentsPage workspaceSlug={workspaceSlug} />;
}
