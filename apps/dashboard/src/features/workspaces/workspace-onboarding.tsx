"use client";

import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useWorkspaceScope } from "@/features/workspaces/hooks";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { queryKeys } from "@/lib/query-keys";
import { WorkspaceProvisioningWizard } from "./workspace-provisioning-wizard";

export function WorkspaceOnboarding({ slug }: { slug: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspace, workspaceQuery, accessQuery } = useWorkspaceScope(slug);
  useEffect(() => {
    if (accessQuery.data?.onboarding_completed) {
      router.replace(`/w/${encodeURIComponent(slug)}/overview`);
    }
  }, [accessQuery.data?.onboarding_completed, router, slug]);
  const mutation = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.completeWorkspaceOnboarding(workspace.id);
    },
    onSuccess: async () => {
      if (!workspace) return;
      await queryClient.invalidateQueries({
        queryKey: queryKeys.access(workspace.id),
      });
      router.replace(`/w/${encodeURIComponent(slug)}/overview`);
    },
  });

  if (
    workspaceQuery.isPending ||
    (workspace && accessQuery.isPending) ||
    accessQuery.data?.onboarding_completed
  ) {
    return (
      <div className="page-content">
        <div className="entry-loading" role="status">
          <LoaderCircle aria-hidden="true" className="spin" size={18} />
          Preparing workspace onboarding
        </div>
      </div>
    );
  }
  if (workspaceQuery.isError || accessQuery.isError || !workspace) {
    const error = workspaceQuery.error ?? accessQuery.error;
    return (
      <div className="page-content">
        <section
          className="empty-state"
          aria-labelledby="onboarding-error-title"
        >
          <h1 id="onboarding-error-title">Workspace onboarding unavailable</h1>
          <p>
            {error
              ? errorMessage(error)
              : "This workspace is no longer available."}
          </p>
          <button
            className="button button-secondary"
            onClick={() => {
              if (workspaceQuery.isError) void workspaceQuery.refetch();
              if (accessQuery.isError) void accessQuery.refetch();
            }}
            type="button"
          >
            Try again
          </button>
        </section>
      </div>
    );
  }

  if (accessQuery.data?.role === "owner") {
    return <WorkspaceProvisioningWizard slug={slug} workspace={workspace} />;
  }

  return (
    <div className="page-content">
      <section
        aria-labelledby="workspace-onboarding-title"
        className="empty-state workspace-onboarding"
      >
        <p className="eyebrow">Workspace setup</p>
        <h1 id="workspace-onboarding-title">Welcome to {workspace.name}</h1>
        <p>
          Your workspace is ready. You can invite teammates and connect data
          sources from the dashboard whenever you’re ready.
        </p>
        {mutation.isError && (
          <div className="inline-alert error-alert" role="alert">
            {errorMessage(mutation.error)}
          </div>
        )}
        <button
          className="button button-primary"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
          type="button"
        >
          {mutation.isPending ? (
            <>
              <LoaderCircle aria-hidden="true" className="spin" size={16} />
              Finishing setup…
            </>
          ) : (
            <>
              Open workspace dashboard
              <ArrowRight aria-hidden="true" size={16} />
            </>
          )}
        </button>
      </section>
    </div>
  );
}
