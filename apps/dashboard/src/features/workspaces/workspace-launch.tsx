"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  ErrorState,
  LoadingState,
  AccessDenied,
} from "@/components/ui/feedback";
import { useWorkspaceScope } from "./hooks";
import {
  workspaceOnboardingPath,
  workspaceOverviewPath,
} from "./workspace-entry-paths";

export function WorkspaceLaunch({ slug }: { slug: string }) {
  const router = useRouter();
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(slug);
  const canRead = permissions.has("workspace.read");
  const completion = accessQuery.data?.onboarding_completed;
  useEffect(() => {
    if (workspace && canRead && typeof completion === "boolean")
      router.replace(
        completion
          ? workspaceOverviewPath(slug)
          : workspaceOnboardingPath(slug),
      );
  }, [canRead, completion, router, slug, workspace]);
  return (
    <main className="entry-page" id="main-content">
      {workspaceQuery.isError || accessQuery.isError ? (
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() => {
            if (workspaceQuery.isError) void workspaceQuery.refetch();
            if (accessQuery.isError) void accessQuery.refetch();
          }}
        />
      ) : !workspaceQuery.isPending &&
        (!workspace || (!accessQuery.isPending && !canRead)) ? (
        <AccessDenied href="/" />
      ) : canRead &&
        !accessQuery.isPending &&
        typeof completion !== "boolean" ? (
        <ErrorState
          error={new Error("Workspace setup status is unavailable.")}
          onRetry={() => void accessQuery.refetch()}
        />
      ) : (
        <LoadingState label="Opening workspace" />
      )}
    </main>
  );
}
