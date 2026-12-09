import type { Metadata } from "next";
import { ConnectorsPage } from "@/features/connectors/connectors-page";

export const metadata: Metadata = { title: "Connectors" };

export default async function Connectors({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <ConnectorsPage workspaceSlug={workspaceSlug} />;
}
