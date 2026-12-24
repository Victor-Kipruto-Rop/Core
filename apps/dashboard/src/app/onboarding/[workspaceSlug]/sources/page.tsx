import { WorkspaceSourceSetup } from "@/features/workspaces/workspace-source-setup";

export default async function WorkspaceSourceSetupPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <WorkspaceSourceSetup slug={workspaceSlug} />;
}
