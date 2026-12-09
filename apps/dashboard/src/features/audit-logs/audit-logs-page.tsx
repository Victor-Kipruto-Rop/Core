"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/ui/data-table";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type AuditLog } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function AuditLogsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditLog>();
  const auditQuery = useQuery({
    queryKey: queryKeys.auditLogs(workspace?.id ?? workspaceSlug, page),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.auditLogs(workspace.id, page, signal);
    },
    enabled: Boolean(workspace && permissions.has("audit_logs.read")),
  });
  const columns = useMemo<ColumnDef<AuditLog, unknown>[]>(
    () => [
      {
        accessorKey: "action",
        header: "Event",
        cell: ({ row }) => (
          <button
            className="table-link table-event-button"
            onClick={() => setSelected(row.original)}
            type="button"
          >
            {row.original.action.replaceAll(".", " ")}
          </button>
        ),
      },
      { accessorKey: "actor_type", header: "Actor" },
      {
        accessorKey: "resource_type",
        header: "Resource",
        cell: ({ row }) =>
          `${row.original.resource_type} · ${row.original.resource_id.slice(0, 8)}`,
      },
      {
        accessorKey: "outcome",
        header: "Outcome",
        cell: ({ row }) => <StatusBadge status={row.original.outcome} />,
      },
      {
        accessorKey: "created_at",
        header: "Timestamp",
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        accessorKey: "request_id",
        header: "Request ID",
        cell: ({ row }) => (
          <span className="mono">{row.original.request_id}</span>
        ),
      },
    ],
    [],
  );
  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("audit_logs.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  return (
    <Page>
      <PageHeader
        title="Audit logs"
        description="Read-only workspace events. Sensitive event metadata is not exposed by the API."
      />
      {auditQuery.isPending ? (
        <LoadingState label="Loading audit events" />
      ) : auditQuery.isError ? (
        <ErrorState
          error={auditQuery.error}
          onRetry={() => void auditQuery.refetch()}
        />
      ) : auditQuery.data.data.length === 0 ? (
        <EmptyState
          title="No audit events recorded"
          description="Events recorded by the API will appear here."
        />
      ) : (
        <DataTable
          columns={columns}
          data={auditQuery.data.data}
          emptyDescription="No events match this page’s search."
          searchPlaceholder="Search this page"
          serverPagination={{
            page,
            pageSize: auditQuery.data.pagination.page_size,
            totalItems: auditQuery.data.pagination.total_items,
            totalPages: auditQuery.data.pagination.total_pages,
            onPageChange: setPage,
          }}
        />
      )}
      <Drawer
        description="Read-only sanitized event details."
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
        open={Boolean(selected)}
        title="Audit event"
      >
        {selected && (
          <dl className="detail-list">
            <div>
              <dt>Action</dt>
              <dd>{selected.action}</dd>
            </div>
            <div>
              <dt>Actor type</dt>
              <dd>{selected.actor_type}</dd>
            </div>
            <div>
              <dt>Resource</dt>
              <dd>{selected.resource_type}</dd>
            </div>
            <div>
              <dt>Resource identifier</dt>
              <dd className="mono">{selected.resource_id}</dd>
            </div>
            <div>
              <dt>Outcome</dt>
              <dd>
                <StatusBadge status={selected.outcome} />
              </dd>
            </div>
            <div>
              <dt>Timestamp</dt>
              <dd>{formatDate(selected.created_at)}</dd>
            </div>
            <div>
              <dt>Request ID</dt>
              <dd className="mono">{selected.request_id}</dd>
            </div>
          </dl>
        )}
      </Drawer>
    </Page>
  );
}
