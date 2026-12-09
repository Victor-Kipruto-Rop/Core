"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DataTable } from "@/components/ui/data-table";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type Dataset } from "@/lib/api/client";
import { formatBytes, formatCount, formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function DatasetsPage({
  workspaceSlug,
  catalogMode = false,
}: {
  workspaceSlug: string;
  catalogMode?: boolean;
}) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const datasetsQuery = useQuery({
    queryKey: queryKeys.datasets(
      workspace?.id ?? workspaceSlug,
      page,
      debouncedSearch,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.datasets(workspace.id, {
        page,
        search: debouncedSearch,
        signal,
      });
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const columns = useMemo<ColumnDef<Dataset, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Dataset",
        cell: ({ row }) => (
          <div className="table-primary-cell">
            <Link
              className="table-link"
              href={`/w/${workspaceSlug}/datasets/${row.original.id}`}
            >
              {row.original.name}
            </Link>
            <span>{row.original.description || "No description"}</span>
          </div>
        ),
      },
      { accessorKey: "dataset_type", header: "Type" },
      {
        accessorKey: "business_domain",
        header: "Business domain",
        cell: ({ row }) => row.original.business_domain || "Unassigned",
      },
      {
        accessorFn: (row) => row.catalog_tags.join(", "),
        header: "Tags",
      },
      { accessorKey: "storage_layer", header: "Storage layer" },
      {
        accessorKey: "record_count",
        header: "Records",
        cell: ({ row }) => formatCount(row.original.record_count),
      },
      {
        accessorKey: "size_bytes",
        header: "Size",
        cell: ({ row }) => formatBytes(row.original.size_bytes),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "updated_at",
        header: "Last updated",
        cell: ({ row }) => formatDate(row.original.updated_at),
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
  if (!permissions.has("datasets.read"))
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
        title={catalogMode ? "Data catalog" : "Datasets"}
        description={
          catalogMode
            ? "Search dataset descriptions, business domains, tags, and registered schema fields."
            : "Browse dataset metadata and version history. Data previews and downloads are not available."
        }
      />
      {datasetsQuery.isPending ? (
        <LoadingState label="Loading datasets" />
      ) : datasetsQuery.isError ? (
        <ErrorState
          error={datasetsQuery.error}
          onRetry={() => void datasetsQuery.refetch()}
        />
      ) : datasetsQuery.data.data.length === 0 ? (
        <EmptyState
          title="No datasets registered"
          description="Datasets will appear after a supported workflow creates metadata."
        />
      ) : (
        <DataTable
          columns={columns}
          data={datasetsQuery.data.data}
          emptyDescription="No datasets match this search."
          searchPlaceholder={
            catalogMode
              ? "Search names, tags, domains, and schema fields"
              : "Search datasets"
          }
          serverPagination={{
            page,
            pageSize: datasetsQuery.data.pagination.page_size,
            totalItems: datasetsQuery.data.pagination.total_items,
            totalPages: datasetsQuery.data.pagination.total_pages,
            onPageChange: setPage,
          }}
          serverSearch={{ value: search, onChange: setSearch }}
        />
      )}
    </Page>
  );
}
