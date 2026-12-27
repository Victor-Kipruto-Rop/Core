import { WorkspaceAIConfiguration } from "@/features/workspaces/workspace-ai-configuration";

export default async function WorkspaceAISetupPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <WorkspaceAIConfiguration slug={workspaceSlug} />;
}
