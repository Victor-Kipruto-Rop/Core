import type { Metadata } from "next";
import { StoragePage } from "@/features/storage/storage-page";

export const metadata: Metadata = { title: "Cloud storage" };

export default async function Storage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <StoragePage workspaceSlug={workspaceSlug} />;
}
