"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  Activity,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Layers3,
  Plus,
  Search,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

import "./pipeline-registry.css";

const createSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(255),
  description: z.string().max(1000).optional(),
});

type CreateValues = z.infer<typeof createSchema>;

export function PipelinesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions, workspaceQuery, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  if (workspaceQuery.isError || accessQuery.isError) {
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() => {
            if (workspaceQuery.isError) void workspaceQuery.refetch();
            if (accessQuery.isError) void accessQuery.refetch();
          }}
        />
      </Page>
    );
  }
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending)) {
    return (
      <Page>
        <LoadingState label="Checking pipeline access" />
      </Page>
    );
  }
  if (!workspace || !permissions.has("pipelines.read")) {
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  }
  return (
    <PipelineRegistry
      key={workspace.id}
      workspace={workspace}
      canCreate={permissions.has("pipelines.create")}
      canUseTemplates={
        permissions.has("pipelines.create") &&
        permissions.has("data_sources.read")
      }
    />
  );
}

function PipelineRegistry({
  workspace,
  canCreate,
  canUseTemplates,
}: {
  workspace: NonNullable<ReturnType<typeof useWorkspaceScope>["workspace"]>;
  canCreate: boolean;
  canUseTemplates: boolean;
}) {
  const { slug: workspaceSlug, id: workspaceId } = workspace;
  const base = `/w/${encodeURIComponent(workspaceSlug)}`;
  const router = useRouter();
  const newButton = useRef<HTMLButtonElement>(null);
  const templateButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = (event: Event, button: HTMLButtonElement | null) => {
    if (button?.isConnected) {
      event.preventDefault();
      button.focus();
    }
  };
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [templateDrawerOpen, setTemplateDrawerOpen] = useState(false);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateSourceId, setTemplateSourceId] = useState("");
  const [sourcePage, setSourcePage] = useState(1);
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
    if (!canCreate || !onboardingMode || onboardingOpened.current) return;
    onboardingOpened.current = true;
    setDrawerOpen(true);
  }, [canCreate, onboardingMode]);
  const pipelinesQuery = useQuery({
    queryKey: queryKeys.pipelines(workspaceId, page, debouncedSearch),
    queryFn: async ({ signal }) => {
      return api.pipelines(workspace.id, {
        page,
        search: debouncedSearch,
        signal,
      });
    },
  });
  const templatesQuery = useQuery({
    queryKey: ["workspace", workspaceId, "pipeline-templates"],
    queryFn: ({ signal }) => {
      return api.pipelineTemplates(workspace.id, signal);
    },
    enabled: canUseTemplates && templateDrawerOpen,
  });
  const sourcesQuery = useQuery({
    queryKey: ["workspace", workspaceId, "template-data-sources", sourcePage],
    queryFn: ({ signal }) => {
      return api.dataSources(workspaceId, sourcePage, signal);
    },
    enabled: templateDrawerOpen && canUseTemplates,
  });
  const refreshRegistry = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["workspace", workspaceId, "pipelines"],
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.overview(workspaceId),
      }),
    ]);
  };
  const createMutation = useMutation({
    mutationFn: (values: CreateValues) => {
      return api.createPipeline(workspace.id, {
        name: values.name,
        description: values.description || null,
      });
    },
    onSuccess: async () => {
      notify.success("Pipeline draft created.");
      setDrawerOpen(false);
      setSearch("");
      setDebouncedSearch("");
      setPage(1);
      await refreshRegistry();
      if (onboardingMode)
        router.replace(`/onboarding/${encodeURIComponent(workspaceSlug)}`);
    },
    onError: (error) => notify.fromError(error),
  });
  const createFromTemplateMutation = useMutation({
    mutationFn: () => {
      if (
        !selectedTemplateKey ||
        templateName.trim().length < 2 ||
        !templateSourceId
      ) {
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
      await refreshRegistry();
      if (onboardingMode)
        router.replace(`/onboarding/${encodeURIComponent(workspaceSlug)}`);
      else
        router.push(
          `${base}/pipelines/${encodeURIComponent(result.data.pipeline.id)}`,
        );
    },
    onError: (error) => notify.fromError(error),
  });
  useEffect(() => {
    if (!selectedTemplateKey && templatesQuery.data?.length) {
      setSelectedTemplateKey(templatesQuery.data[0].key);
    }
  }, [selectedTemplateKey, templatesQuery.data]);
  const selectedTemplate = templatesQuery.data?.find(
    (item) => item.key === selectedTemplateKey,
  );
  const data = pipelinesQuery.data;
  const searchPending = search.trim() !== debouncedSearch;
  const changeSearch = (value: string) => setSearch(value);
  const openTemplate = () => {
    setTemplateSourceId("");
    setSourcePage(1);
    createFromTemplateMutation.reset();
    setTemplateDrawerOpen(true);
  };
  return (
    <Page className="pipeline-registry">
      <header className="pipeline-registry-hero">
        <div>
          <p className="pipeline-eyebrow">
            <Workflow aria-hidden="true" size={15} /> Data engineering
          </p>
          <h1>Pipelines</h1>
          <p>
            Build and publish versioned workflows for{" "}
            <strong>{workspace.name}</strong>. Review each pipeline’s status and
            open it to work on its definition.
          </p>
          <div className="pipeline-hero-actions">
            {canCreate && (
              <button
                className="pipeline-hero-primary"
                ref={newButton}
                onClick={() => {
                  createMutation.reset();
                  setDrawerOpen(true);
                }}
                type="button"
              >
                <Plus aria-hidden="true" size={17} /> New pipeline
              </button>
            )}
            {canUseTemplates && (
              <button
                className="pipeline-hero-secondary"
                ref={templateButton}
                onClick={openTemplate}
                type="button"
              >
                <Layers3 aria-hidden="true" size={17} /> Create from template
              </button>
            )}
            <Link
              href={`${base}/pipeline-runs`}
              className="pipeline-hero-secondary"
            >
              <Activity aria-hidden="true" size={16} /> View runs
            </Link>
          </div>
        </div>
        <aside aria-label="Pipeline lifecycle" className="pipeline-lifecycle">
          <p className="pipeline-eyebrow">Pipeline lifecycle</p>
          <ol>
            <li>
              <span>01</span>
              <div>
                <strong>Build</strong>
                <small>Start from a blank draft or a template.</small>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Validate and publish</strong>
                <small>Validate a version before publishing it.</small>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Track execution</strong>
                <small>Open Pipeline runs for actual execution results.</small>
              </div>
            </li>
          </ol>
        </aside>
      </header>
      <section
        className="pipeline-inventory"
        aria-labelledby="pipeline-inventory-title"
      >
        <header className="pipeline-inventory-header">
          <div>
            <p className="pipeline-eyebrow">Workspace inventory</p>
            <h2 id="pipeline-inventory-title">All pipelines</h2>
            {data && !searchPending && (
              <p role="status">
                {data.pagination.total_items.toLocaleString()}{" "}
                {debouncedSearch ? "matching" : "total"}{" "}
                {data.pagination.total_items === 1 ? "pipeline" : "pipelines"}
              </p>
            )}
          </div>
          <div className="pipeline-search">
            <label className="search-field">
              <Search aria-hidden="true" size={16} />
              <span className="sr-only">Search pipelines</span>
              <input
                maxLength={255}
                onChange={(event) => changeSearch(event.target.value)}
                placeholder="Search pipelines"
                value={search}
              />
            </label>
            {!!search && (
              <button
                className="button button-secondary button-small"
                onClick={() => changeSearch("")}
                type="button"
              >
                Clear
              </button>
            )}
          </div>
        </header>
        <div
          className="pipeline-results"
          aria-busy={searchPending || pipelinesQuery.isPending}
        >
          {searchPending || pipelinesQuery.isPending ? (
            <LoadingState
              label={
                searchPending || debouncedSearch
                  ? "Searching pipelines"
                  : "Loading pipelines"
              }
            />
          ) : pipelinesQuery.isError ? (
            <ErrorState
              error={pipelinesQuery.error}
              onRetry={() => void pipelinesQuery.refetch()}
            />
          ) : data?.data.length ? (
            <>
              <ul className="pipeline-list" aria-label="Pipelines">
                {data.data.map((pipeline) => (
                  <li key={pipeline.id}>
                    <div className="pipeline-row-title">
                      <div className="pipeline-row-symbol">
                        <Workflow aria-hidden="true" size={19} />
                      </div>
                      <div>
                        <Link
                          className="table-link"
                          href={`${base}/pipelines/${encodeURIComponent(pipeline.id)}`}
                        >
                          {pipeline.name}{" "}
                          <ArrowUpRight aria-hidden="true" size={14} />
                        </Link>
                        {pipeline.description && <p>{pipeline.description}</p>}
                      </div>
                    </div>
                    <div className="pipeline-row-metadata">
                      <div>
                        <span>Status</span>
                        <StatusBadge status={pipeline.status} />
                      </div>
                      <div>
                        <span>Version</span>
                        <strong>
                          {pipeline.published_version_id
                            ? "Published version"
                            : pipeline.current_version_id
                              ? "Draft version"
                              : "Not versioned"}
                        </strong>
                      </div>
                      <div>
                        <span>Updated</span>
                        <time dateTime={pipeline.updated_at}>
                          {formatDate(pipeline.updated_at)}
                        </time>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination
                label="Pipeline pages"
                page={data.pagination.page}
                totalPages={data.pagination.total_pages}
                onChange={setPage}
              />
            </>
          ) : (
            <EmptyState
              title={
                debouncedSearch ? "No matching pipelines" : "No pipelines yet"
              }
              description={
                debouncedSearch
                  ? "Try a different search or clear the filter."
                  : canUseTemplates
                    ? "Start with a blank draft, or use an executable template with an existing source."
                    : canCreate
                      ? "Start with a blank draft."
                      : "No pipelines are available to view in this workspace."
              }
              action={
                debouncedSearch ? (
                  <button
                    className="button button-secondary"
                    onClick={() => changeSearch("")}
                    type="button"
                  >
                    Clear search
                  </button>
                ) : undefined
              }
            />
          )}
        </div>
      </section>
      {canCreate && (
        <Drawer
          description="This creates a pipeline record only; it does not configure or run tasks."
          onCloseAutoFocus={(event) => restoreFocus(event, newButton.current)}
          onOpenChange={setDrawerOpen}
          open={drawerOpen}
          title="Create pipeline"
        >
          <PipelineCreateForm
            onCancel={() => setDrawerOpen(false)}
            onSubmit={(values) => createMutation.mutate(values)}
            pending={createMutation.isPending}
            error={createMutation.error}
          />
        </Drawer>
      )}
      {canUseTemplates && (
        <Drawer
          description="Templates use executable source and storage tasks. Credentials remain in the selected data source."
          onCloseAutoFocus={(event) =>
            restoreFocus(event, templateButton.current)
          }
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
                  onChange={(event) =>
                    setSelectedTemplateKey(event.target.value)
                  }
                  value={selectedTemplateKey}
                >
                  {templatesQuery.data.map((template) => (
                    <option key={template.key} value={template.key}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </label>
              {selectedTemplate && (
                <div className="pipeline-template-guide">
                  <p>{selectedTemplate.description}</p>
                  <ul aria-label="Template steps">
                    {selectedTemplate.node_types.map((type, index) => (
                      <li key={`${type}-${index}`}>
                        {type.replaceAll(".", " ").replaceAll("_", " ")}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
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
                <>
                  <label className="form-field">
                    <span>Data source</span>
                    <select
                      onChange={(event) =>
                        setTemplateSourceId(event.target.value)
                      }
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
                  <Pagination
                    label="Source pages"
                    page={sourcesQuery.data.pagination.page}
                    totalPages={sourcesQuery.data.pagination.total_pages}
                    onChange={(next) => {
                      setTemplateSourceId("");
                      setSourcePage(next);
                    }}
                  />
                </>
              )}
              {sourcesQuery.data?.pagination.total_items === 0 && (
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
                    !selectedTemplate ||
                    templateName.trim().length < 2 ||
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
      )}
    </Page>
  );
}

function Pagination({
  label,
  page,
  totalPages,
  onChange,
}: {
  label: string;
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages < 2) return null;
  return (
    <nav className="pipeline-pagination" aria-label={label}>
      <span>
        Page {page} of {totalPages}
      </span>
      <div>
        <button
          className="button button-secondary button-small"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          type="button"
        >
          <ChevronLeft aria-hidden="true" size={14} /> Previous
        </button>
        <button
          className="button button-secondary button-small"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          type="button"
        >
          Next <ChevronRight aria-hidden="true" size={14} />
        </button>
      </div>
    </nav>
  );
}

function PipelineCreateForm({
  onCancel,
  onSubmit,
  pending,
  error,
}: {
  onCancel: () => void;
  onSubmit: (values: CreateValues) => void;
  pending: boolean;
  error: Error | null;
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
      {error && <ErrorState error={error} />}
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
