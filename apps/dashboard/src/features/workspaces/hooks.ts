"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";

export function useWorkspaceScope(slug: string) {
  const workspacesQuery = useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: async ({ signal }) =>
      (await api.workspaces(undefined, signal)).data,
  });
  const workspace = workspacesQuery.data?.find((item) => item.slug === slug);
  const accessQuery = useQuery({
    queryKey: queryKeys.access(workspace?.id ?? slug),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.workspaceContext(workspace.id, signal)).data;
    },
    enabled: Boolean(workspace),
  });
  return {
    workspace,
    workspaceQuery: workspacesQuery,
    accessQuery,
    permissions: new Set(accessQuery.data?.permissions ?? []),
  };
}
