import type { Metadata } from "next";
import { PipelinesPage } from "@/features/pipelines/pipelines-page";

export const metadata: Metadata = { title: "Pipelines" };

export default async function Pipelines({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <PipelinesPage workspaceSlug={workspaceSlug} />;
}
