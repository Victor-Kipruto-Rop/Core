"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/ui/data-table";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type PipelineRun } from "@/lib/api/client";
import { formatDate, formatDuration } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function PipelineRunsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const [page, setPage] = useState(1);
  const runsQuery = useQuery({
    queryKey: queryKeys.pipelineRuns(workspace?.id ?? workspaceSlug, page),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineRuns(workspace.id, { page, signal });
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const columns = useMemo<ColumnDef<PipelineRun, unknown>[]>(
    () => [
      {
        accessorKey: "id",
        header: "Run",
        cell: ({ row }) => (
          <Link
            className="table-link mono"
            href={`/w/${workspaceSlug}/pipeline-runs/${row.original.id}`}
          >
            {row.original.id.slice(0, 8)}
          </Link>
        ),
      },
      {
        accessorKey: "pipeline_name",
        header: "Pipeline",
      },
      { accessorKey: "trigger_type", header: "Trigger" },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "started_at",
        header: "Started",
        cell: ({ row }) => formatDate(row.original.started_at),
      },
      {
        accessorKey: "completed_at",
        header: "Duration",
        cell: ({ row }) => formatDuration(row.original.duration_ms),
      },
    ],
    [workspaceSlug],
  );

  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("pipelines.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  if (runsQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading pipeline runs" />
      </Page>
    );
  if (runsQuery.isError)
    return (
      <Page>
        <ErrorState
          error={runsQuery.error}
          onRetry={() => void runsQuery.refetch()}
        />
      </Page>
    );
  return (
    <Page>
      <PageHeader
        title="Pipeline runs"
        description="Durable execution history submitted to the orchestration worker."
      />
      {runsQuery.data.data.length === 0 ? (
        <EmptyState
          title="No pipeline runs recorded"
          description="No execution history is available for this workspace yet."
        />
      ) : (
        <DataTable
          columns={columns}
          data={runsQuery.data.data}
          searchPlaceholder="Search this page"
          serverPagination={{
            page,
            pageSize: runsQuery.data.pagination.page_size,
            totalItems: runsQuery.data.pagination.total_items,
            totalPages: runsQuery.data.pagination.total_pages,
            onPageChange: setPage,
          }}
        />
      )}
    </Page>
  );
}
