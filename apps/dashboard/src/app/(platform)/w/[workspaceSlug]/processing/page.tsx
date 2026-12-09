import type { Metadata } from "next";
import { ProcessingPage } from "@/features/processing/processing-page";

export const metadata: Metadata = { title: "Processing" };

export default async function Processing({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <ProcessingPage workspaceSlug={workspaceSlug} />;
}
