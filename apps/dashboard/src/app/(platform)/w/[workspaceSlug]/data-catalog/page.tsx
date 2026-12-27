import type { Metadata } from "next";
import { CatalogPage } from "@/features/datasets/catalog-page";

export const metadata: Metadata = { title: "Data Catalog" };

export default async function DataCatalog({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <CatalogPage workspaceSlug={workspaceSlug} />;
}
