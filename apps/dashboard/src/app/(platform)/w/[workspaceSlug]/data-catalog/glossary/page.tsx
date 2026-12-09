import type { Metadata } from "next";
import { GlossaryPage } from "@/features/datasets/glossary-page";

export const metadata: Metadata = { title: "Business Glossary" };

export default async function BusinessGlossary({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <GlossaryPage workspaceSlug={workspaceSlug} />;
}
