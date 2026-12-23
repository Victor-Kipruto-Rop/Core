import { WorkspaceOnboarding } from "@/features/workspaces/workspace-onboarding";

export default async function WorkspaceOnboardingPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return (
    <div className="onboarding-content">
      <WorkspaceOnboarding slug={workspaceSlug} />
    </div>
  );
}
