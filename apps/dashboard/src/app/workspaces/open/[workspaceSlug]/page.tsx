import type { Metadata } from "next";
import { VerifiedWorkspaceEntry } from "@/features/workspaces/verified-workspace-entry";
import { WorkspaceLaunch } from "@/features/workspaces/workspace-launch";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function WorkspaceLaunchPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return (
    <VerifiedWorkspaceEntry>
      <WorkspaceLaunch slug={workspaceSlug} />
    </VerifiedWorkspaceEntry>
  );
}
