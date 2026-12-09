"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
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
import { api, type Pipeline } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

const createSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(255),
  description: z.string().max(1000).optional(),
});

type CreateValues = z.infer<typeof createSchema>;

export function PipelinesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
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
  const pipelinesQuery = useQuery({
    queryKey: queryKeys.pipelines(
      workspace?.id ?? workspaceSlug,
      page,
      debouncedSearch,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelines(workspace.id, {
        page,
        search: debouncedSearch,
        signal,
      });
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const createMutation = useMutation({
    mutationFn: (values: CreateValues) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createPipeline(workspace.id, {
        name: values.name,
        description: values.description || null,
      });
    },
    onSuccess: async () => {
      notify.success("Pipeline metadata created.");
      setDrawerOpen(false);
      if (workspace) {
        await queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "pipelines"],
        });
        await queryClient.invalidateQueries({
          queryKey: queryKeys.overview(workspace.id),
        });
      }
    },
    onError: (error) => notify.fromError(error),
  });
  const columns = useMemo<ColumnDef<Pipeline, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Pipeline",
        cell: ({ row }) => (
          <div className="table-primary-cell">
            <Link
              className="table-link"
              href={`/w/${workspaceSlug}/pipelines/${row.original.id}`}
            >
              {row.original.name}
            </Link>
            <span>{row.original.description || "No description"}</span>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorFn: (row) => row.current_version_id ?? "N/A",
        header: "Current version",
        cell: ({ row }) =>
          row.original.current_version_id ? "Version assigned" : "No version",
      },
      {
        accessorKey: "created_at",
        header: "Created",
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        accessorKey: "updated_at",
        header: "Updated",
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
  if (!permissions.has("pipelines.read"))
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
        title="Pipelines"
        description="Manage pipeline definitions and version history. Execution is not enabled yet."
        actions={
          permissions.has("pipelines.create") ? (
            <button
              className="button button-primary"
              onClick={() => setDrawerOpen(true)}
              type="button"
            >
              <Plus size={16} /> New pipeline
            </button>
          ) : undefined
        }
      />
      {pipelinesQuery.isPending ? (
        <LoadingState label="Loading pipelines" />
      ) : pipelinesQuery.isError ? (
        <ErrorState
          error={pipelinesQuery.error}
          onRetry={() => void pipelinesQuery.refetch()}
        />
      ) : pipelinesQuery.data.data.length === 0 ? (
        <EmptyState
          title="No pipelines yet"
          description="Create pipeline metadata and versions. No pipeline execution engine is active in this phase."
          action={
            permissions.has("pipelines.create") ? (
              <button
                className="button button-primary"
                onClick={() => setDrawerOpen(true)}
                type="button"
              >
                <Plus size={16} /> Create pipeline
              </button>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={pipelinesQuery.data.data}
          emptyDescription="No pipelines match this search."
          searchPlaceholder="Search pipeline names"
          serverPagination={{
            page,
            pageSize: pipelinesQuery.data.pagination.page_size,
            totalItems: pipelinesQuery.data.pagination.total_items,
            totalPages: pipelinesQuery.data.pagination.total_pages,
            onPageChange: setPage,
          }}
          serverSearch={{ value: search, onChange: setSearch }}
        />
      )}
      <Drawer
        description="This creates a pipeline record only; it does not configure or run tasks."
        onOpenChange={setDrawerOpen}
        open={drawerOpen}
        title="Create pipeline"
      >
        <PipelineCreateForm
          onCancel={() => setDrawerOpen(false)}
          onSubmit={(values) => createMutation.mutate(values)}
          pending={createMutation.isPending}
        />
      </Drawer>
    </Page>
  );
}

function PipelineCreateForm({
  onCancel,
  onSubmit,
  pending,
}: {
  onCancel: () => void;
  onSubmit: (values: CreateValues) => void;
  pending: boolean;
}) {
  const form = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: "", description: "" },
  });
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <label className="form-field">
        <span>
          Pipeline name <b aria-hidden="true">*</b>
        </span>
        <input {...form.register("name")} />
        {form.formState.errors.name && (
          <small role="alert">{form.formState.errors.name.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>Description</span>
        <textarea rows={4} {...form.register("description")} />
      </label>
      <div className="form-actions">
        <button
          className="button button-secondary"
          disabled={pending}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={pending}
          type="submit"
        >
          {pending ? "Creating…" : "Create pipeline"}
        </button>
      </div>
    </form>
  );
}
