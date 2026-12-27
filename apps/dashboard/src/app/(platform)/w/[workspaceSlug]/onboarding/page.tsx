import { redirect } from "next/navigation";
import { workspaceOnboardingPath } from "@/features/workspaces/workspace-entry-paths";

/** Preserve old bookmarks while all setup screens remain outside the dashboard. */
export default async function LegacyWorkspaceOnboarding({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  redirect(workspaceOnboardingPath(workspaceSlug));
}
