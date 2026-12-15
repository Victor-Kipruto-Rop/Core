"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [templateDrawerOpen, setTemplateDrawerOpen] = useState(false);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateSourceId, setTemplateSourceId] = useState("");
  const onboardingMode = searchParams.get("onboarding") === "1";
  const onboardingOpened = useRef(false);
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
  useEffect(() => {
    if (!onboardingMode || onboardingOpened.current) return;
    onboardingOpened.current = true;
    setDrawerOpen(true);
  }, [onboardingMode]);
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
  const templatesQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "pipeline-templates",
    ],
    queryFn: ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineTemplates(workspace.id, signal);
    },
    enabled: Boolean(workspace && permissions.has("pipelines.create")),
  });
  const sourcesQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "template-data-sources",
    ],
    queryFn: ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.dataSources(workspace.id, 1, signal);
    },
    enabled: Boolean(
      workspace &&
      templateDrawerOpen &&
      permissions.has("pipelines.create") &&
      permissions.has("data_sources.read"),
    ),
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
      if (onboardingMode) {
        router.replace(`/onboarding/${encodeURIComponent(workspaceSlug)}`);
      }
    },
    onError: (error) => notify.fromError(error),
  });
  const createFromTemplateMutation = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("Workspace not found");
      if (!selectedTemplateKey || !templateName.trim() || !templateSourceId) {
        throw new Error("Choose a template, name, and data source.");
      }
      return api.createPipelineFromTemplate(workspace.id, selectedTemplateKey, {
        name: templateName.trim(),
        source_id: templateSourceId,
      });
    },
    onSuccess: async (result) => {
      notify.success("Pipeline created from template.");
      setTemplateDrawerOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace?.id ?? "", "pipelines"],
      });
      if (onboardingMode) {
        router.replace(`/onboarding/${encodeURIComponent(workspaceSlug)}`);
      } else {
        window.location.assign(
          `/w/${encodeURIComponent(workspaceSlug)}/pipelines/${result.data.pipeline.id}`,
        );
      }
    },
    onError: (error) => notify.fromError(error),
  });
  useEffect(() => {
    if (!selectedTemplateKey && templatesQuery.data?.length) {
      setSelectedTemplateKey(templatesQuery.data[0].key);
    }
  }, [selectedTemplateKey, templatesQuery.data]);
  useEffect(() => {
    const activeSources = sourcesQuery.data?.data ?? [];
    if (
      activeSources.length > 0 &&
      !activeSources.some((source) => source.id === templateSourceId)
    ) {
      setTemplateSourceId(activeSources[0].id);
    }
  }, [sourcesQuery.data, templateSourceId]);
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
        description="Build, validate, publish, and monitor workspace pipelines."
        actions={
          permissions.has("pipelines.create") ? (
            <div className="form-actions">
              <button
                className="button button-secondary"
                onClick={() => setTemplateDrawerOpen(true)}
                type="button"
              >
                Create from template
              </button>
              <button
                className="button button-primary"
                onClick={() => setDrawerOpen(true)}
                type="button"
              >
                <Plus size={16} /> New pipeline
              </button>
            </div>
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
      <Drawer
        description="Templates use executable source and storage tasks. Credentials remain in the selected data source."
        onOpenChange={setTemplateDrawerOpen}
        open={templateDrawerOpen}
        title="Create pipeline from template"
      >
        {templatesQuery.isPending ? (
          <LoadingState label="Loading pipeline templates" />
        ) : templatesQuery.isError ? (
          <ErrorState
            error={templatesQuery.error}
            onRetry={() => void templatesQuery.refetch()}
          />
        ) : templatesQuery.data.length === 0 ? (
          <EmptyState
            title="No executable templates"
            description="No verified pipeline templates are currently available."
          />
        ) : !permissions.has("data_sources.read") ? (
          <AccessDenied />
        ) : (
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              createFromTemplateMutation.mutate();
            }}
          >
            <label className="form-field">
              <span>Template</span>
              <select
                onChange={(event) => setSelectedTemplateKey(event.target.value)}
                value={selectedTemplateKey}
              >
                {templatesQuery.data.map((template) => (
                  <option key={template.key} value={template.key}>
                    {template.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              {
                templatesQuery.data.find(
                  (template) => template.key === selectedTemplateKey,
                )?.description
              }
            </p>
            <label className="form-field">
              <span>Pipeline name</span>
              <input
                maxLength={255}
                minLength={2}
                onChange={(event) => setTemplateName(event.target.value)}
                required
                value={templateName}
              />
            </label>
            {sourcesQuery.isPending ? (
              <LoadingState label="Loading data sources" />
            ) : sourcesQuery.isError ? (
              <ErrorState
                error={sourcesQuery.error}
                onRetry={() => void sourcesQuery.refetch()}
              />
            ) : (
              <label className="form-field">
                <span>Data source</span>
                <select
                  onChange={(event) => setTemplateSourceId(event.target.value)}
                  required
                  value={templateSourceId}
                >
                  <option value="">Choose a data source</option>
                  {sourcesQuery.data.data.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {sourcesQuery.data?.data.length === 0 && (
              <p role="status">
                Create a data source before using this template.
              </p>
            )}
            {createFromTemplateMutation.isError && (
              <ErrorState error={createFromTemplateMutation.error} />
            )}
            <div className="form-actions">
              <button
                className="button button-secondary"
                onClick={() => setTemplateDrawerOpen(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="button button-primary"
                disabled={
                  createFromTemplateMutation.isPending ||
                  sourcesQuery.isPending ||
                  sourcesQuery.isError ||
                  !templateName.trim() ||
                  !templateSourceId
                }
                type="submit"
              >
                {createFromTemplateMutation.isPending
                  ? "Creating…"
                  : "Create pipeline"}
              </button>
            </div>
          </form>
        )}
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
