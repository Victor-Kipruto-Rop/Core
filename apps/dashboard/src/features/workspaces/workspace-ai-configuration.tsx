"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "./hooks";
import { WorkspaceAIStep } from "./workspace-ai-step";
import {
  workspaceOnboardingPath,
  workspaceOverviewPath,
} from "./workspace-entry-paths";

export function WorkspaceAIConfiguration({ slug }: { slug: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspace, workspaceQuery, permissions, accessQuery } =
    useWorkspaceScope(slug);
  const owner = Boolean(
    workspace &&
    accessQuery.data?.role === "owner" &&
    permissions.has("workspace.update"),
  );
  const queryKey = queryKeys.workspaceOnboarding(workspace?.id ?? slug);
  const setup = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api.workspaceOnboarding(workspace?.id ?? slug, signal),
    enabled: owner,
  });
  const returnPath =
    accessQuery.data?.onboarding_completed === true
      ? `/w/${encodeURIComponent(slug)}/settings`
      : workspaceOnboardingPath(slug);
  let body: React.ReactNode;
  if (
    workspaceQuery.isPending ||
    (workspace && accessQuery.isPending) ||
    (owner && setup.isPending)
  ) {
    body = <LoadingState label="Checking model setup" />;
  } else if (workspaceQuery.isError || accessQuery.isError || setup.isError) {
    body = (
      <ErrorState
        error={workspaceQuery.error ?? accessQuery.error ?? setup.error}
        onRetry={() => {
          if (workspaceQuery.isError) void workspaceQuery.refetch();
          if (accessQuery.isError) void accessQuery.refetch();
          if (setup.isError) void setup.refetch();
        }}
      />
    );
  } else if (!owner || !workspace) {
    body = <AccessDenied href={workspaceOverviewPath(slug)} />;
  } else if (setup.data?.data.ai_connection_enabled !== true) {
    body = (
      <EmptyState
        title="AI connections are unavailable"
        description="This deployment has not enabled external AI providers. You can still use non-AI Core tools."
      />
    );
  } else {
    body = (
      <WorkspaceAIStep
        workspaceId={workspace.id}
        connection={setup.data.data.ai_connection ?? null}
        onComplete={async () => {
          await queryClient.invalidateQueries({ queryKey });
          router.replace(returnPath);
        }}
      />
    );
  }

  return (
    <main className="workspace-setup-page" id="main-content">
      <section className="workspace-setup-card">
        <Link className="entry-secondary-link" href={returnPath}>
          <ArrowLeft aria-hidden="true" size={15} /> Back to workspace
        </Link>
        <h1>Workspace AI settings</h1>
        {body}
      </section>
    </main>
  );
}
