"use client";

import {
  AccessDenied,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { DataSourcesPage } from "../data-sources/data-sources-page";
import { useWorkspaceScope } from "./hooks";
import { workspaceOnboardingPath } from "./workspace-entry-paths";

export function WorkspaceSourceSetup({ slug }: { slug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(slug);
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <main className="onboarding-content" id="main-content">
        <LoadingState label="Checking source setup access" />
      </main>
    );
  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <main className="onboarding-content" id="main-content">
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() => {
            if (workspaceQuery.isError) void workspaceQuery.refetch();
            if (accessQuery.isError) void accessQuery.refetch();
          }}
        />
      </main>
    );
  if (
    !workspace ||
    accessQuery.data?.role !== "owner" ||
    accessQuery.data.onboarding_completed !== false ||
    !permissions.has("data_sources.read")
  )
    return (
      <main className="onboarding-content" id="main-content">
        <AccessDenied href={workspaceOnboardingPath(slug)} />
      </main>
    );
  return (
    <div className="onboarding-content">
      <DataSourcesPage workspaceSlug={slug} onboardingEntry />
    </div>
  );
}
