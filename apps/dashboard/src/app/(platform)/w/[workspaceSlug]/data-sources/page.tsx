import type { Metadata } from "next";
import { DataSourcesPage } from "@/features/data-sources/data-sources-page";

export const metadata: Metadata = { title: "Data sources" };

export default async function DataSources({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <DataSourcesPage workspaceSlug={workspaceSlug} />;
}
