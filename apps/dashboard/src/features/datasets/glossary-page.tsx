"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Plus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { api, type GlossaryTerm } from "@/lib/api/client";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

import "./dataset-inventory.css";
import "./glossary-page.css";

export function GlossaryPage({ workspaceSlug }: { workspaceSlug: string }) {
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
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Checking glossary access" />
      </Page>
    );
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <GlossaryWorkspace
      key={workspace.id}
      workspace={workspace}
      canEdit={permissions.has("datasets.update")}
    />
  );
}

function GlossaryWorkspace({
  workspace,
  canEdit,
}: {
  workspace: NonNullable<ReturnType<typeof useWorkspaceScope>["workspace"]>;
  canEdit: boolean;
}) {
  const workspaceSlug = workspace.slug;
  const base = `/w/${encodeURIComponent(workspaceSlug)}`;
  const [formOpen, setFormOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<GlossaryTerm | null>(null);
  const [datasetPage, setDatasetPage] = useState(1);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const newTerm = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = (event: Event) => {
    const target = trigger.current?.isConnected
      ? trigger.current
      : newTerm.current;
    if (target?.isConnected) {
      event.preventDefault();
      target.focus();
    }
  };
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [editing, setEditing] = useState<GlossaryTerm | null>(null);
  const [term, setTerm] = useState("");
  const [definition, setDefinition] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [fieldName, setFieldName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setTerm(editing?.term ?? "");
    setDefinition(editing?.definition ?? "");
    setDatasetId(editing?.dataset_id ?? "");
    setFieldName(editing?.field_name ?? "");
    setSubmitted(false);
  }, [editing]);

  const termsQuery = useQuery({
    queryKey: queryKeys.glossaryTerms(
      workspace?.id ?? workspaceSlug,
      page,
      debouncedSearch,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.glossaryTerms(workspace.id, {
        page,
        pageSize: 25,
        search: debouncedSearch,
        signal,
      });
    },
  });
  const datasetsQuery = useQuery({
    queryKey: [
      ...queryKeys.datasets(workspace.id, datasetPage),
      "glossary-picker",
    ],
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.datasets(workspace.id, {
        page: datasetPage,
        pageSize: 25,
        signal,
      });
    },
    enabled: canEdit && formOpen,
  });

  const invalidateTerms = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["workspace", workspace?.id, "glossary-terms"],
    });
  };
  const createMutation = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createGlossaryTerm(workspace.id, {
        term,
        definition,
        dataset_id: datasetId || null,
        field_name: fieldName || null,
      });
    },
    onSuccess: async () => {
      notify.success("Glossary term created.");
      setFormOpen(false);
      setEditing(null);
      setTerm("");
      setDefinition("");
      setDatasetId("");
      setFieldName("");
      setSubmitted(false);
      await invalidateTerms();
    },
    onError: (error) => notify.fromError(error),
  });
  const updateMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !editing)
        throw new Error("Glossary term is unavailable.");
      return api.updateGlossaryTerm(workspace.id, editing.id, {
        term,
        definition,
        dataset_id: datasetId || null,
        field_name: fieldName || null,
      });
    },
    onSuccess: async () => {
      notify.success("Glossary term updated.");
      setFormOpen(false);
      setEditing(null);
      await invalidateTerms();
    },
    onError: (error) => notify.fromError(error),
  });
  const deleteMutation = useMutation({
    mutationFn: (termId: string) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.deleteGlossaryTerm(workspace.id, termId);
    },
    onSuccess: async () => {
      notify.success("Glossary term deleted.");
      setDeleteTarget(null);
      setPage(1);
      await invalidateTerms();
    },
    onError: (error) => notify.fromError(error),
  });

  const mutationPending =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;
  const mutationError = createMutation.error ?? updateMutation.error;
  const termError = submitted && !term.trim() ? "Enter a glossary term." : null;
  const definitionError =
    submitted && !definition.trim() ? "Enter a definition." : null;
  const datasetName = (id: string | null) =>
    datasetsQuery.data?.data.find((dataset) => dataset.id === id)?.name ??
    "Linked dataset";

  const selecting = search.trim() !== debouncedSearch;
  const result = termsQuery.data;
  const schema = datasetId
    ? datasetsQuery.data?.data.find((dataset) => dataset.id === datasetId)
        ?.schema_definition?.properties
    : undefined;
  const suggestedFields =
    schema && typeof schema === "object" && !Array.isArray(schema)
      ? Object.keys(schema).sort()
      : [];
  const openForm = (value: GlossaryTerm | null, button: HTMLButtonElement) => {
    trigger.current = button;
    createMutation.reset();
    updateMutation.reset();
    setDatasetPage(1);
    setEditing(value);
    setTerm(value?.term ?? "");
    setDefinition(value?.definition ?? "");
    setDatasetId(value?.dataset_id ?? "");
    setFieldName(value?.field_name ?? "");
    setSubmitted(false);
    setFormOpen(true);
  };
  return (
    <Page className="glossary-page">
      <header className="dataset-inventory-hero glossary-hero">
        <div>
          <p className="dataset-kicker">
            <BookOpen size={16} aria-hidden="true" /> Data management
          </p>
          <h1>Business glossary</h1>
          <p>
            Keep shared definitions in one place. Link terms to a dataset or
            schema field so readers can see where each definition applies.
          </p>
          <div className="dataset-hero-actions">
            <Link href={`${base}/data-catalog`}>
              Open data catalog <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            {canEdit && (
              <button
                ref={newTerm}
                className="button button-primary"
                type="button"
                onClick={(event) => openForm(null, event.currentTarget)}
              >
                <Plus size={16} aria-hidden="true" /> New term
              </button>
            )}
          </div>
        </div>
        <div className="dataset-count">
          <span>{debouncedSearch ? "Matching terms" : "Workspace terms"}</span>
          <strong>
            {selecting || termsQuery.isPending || termsQuery.isError
              ? "—"
              : (result?.pagination.total_items.toLocaleString() ?? "—")}
          </strong>
          <small>
            {termsQuery.isError
              ? "Count unavailable"
              : "Definitions recorded in Core"}
          </small>
        </div>
      </header>
      {canEdit && (
        <Drawer
          open={formOpen}
          onOpenChange={(open) => {
            if (!mutationPending) setFormOpen(open);
          }}
          onCloseAutoFocus={restoreFocus}
          title={editing ? "Edit glossary term" : "Add a glossary term"}
          description="A term is unique within this workspace. Link a schema field only if it exists on the selected dataset."
        >
          <form
            className="form-stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              setSubmitted(true);
              if (mutationPending || !term.trim() || !definition.trim()) return;
              if (editing) updateMutation.mutate();
              else createMutation.mutate();
            }}
          >
            <label className="form-field">
              <span>Term</span>
              <input
                autoComplete="off"
                aria-describedby={termError ? "glossary-term-error" : undefined}
                aria-invalid={Boolean(termError)}
                maxLength={255}
                value={term}
                onChange={(event) => setTerm(event.currentTarget.value)}
              />
              {termError && (
                <small id="glossary-term-error" role="alert">
                  {termError}
                </small>
              )}
            </label>
            <label className="form-field">
              <span>Definition</span>
              <textarea
                aria-describedby={
                  definitionError ? "glossary-definition-error" : undefined
                }
                aria-invalid={Boolean(definitionError)}
                maxLength={4000}
                rows={3}
                value={definition}
                onChange={(event) => setDefinition(event.currentTarget.value)}
              />
              {definitionError && (
                <small id="glossary-definition-error" role="alert">
                  {definitionError}
                </small>
              )}
            </label>
            <label className="form-field">
              <span>Linked dataset (optional)</span>
              <select
                value={datasetId}
                onChange={(event) => {
                  setDatasetId(event.currentTarget.value);
                  setFieldName("");
                }}
              >
                <option value="">No dataset link</option>
                {datasetId &&
                  !datasetsQuery.data?.data.some(
                    (dataset) => dataset.id === datasetId,
                  ) && (
                    <option value={datasetId}>Current linked dataset</option>
                  )}
                {(datasetsQuery.data?.data ?? []).map((dataset) => (
                  <option key={dataset.id} value={dataset.id}>
                    {dataset.name}
                  </option>
                ))}
              </select>
            </label>
            {(datasetsQuery.data?.pagination.total_pages ?? 0) > 1 && (
              <nav className="dataset-pager" aria-label="Dataset picker pages">
                <span>
                  Page {datasetPage} of{" "}
                  {datasetsQuery.data?.pagination.total_pages}
                </span>
                <div>
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={datasetPage === 1}
                    onClick={() => setDatasetPage(datasetPage - 1)}
                  >
                    Previous
                  </button>
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    disabled={
                      datasetPage >=
                      (datasetsQuery.data?.pagination.total_pages ?? 1)
                    }
                    onClick={() => setDatasetPage(datasetPage + 1)}
                  >
                    Next
                  </button>
                </div>
              </nav>
            )}
            <label className="form-field">
              <span>Schema field (optional)</span>
              <input
                disabled={!datasetId}
                list="glossary-fields"
                aria-describedby="glossary-field-hint"
                maxLength={255}
                value={fieldName}
                onChange={(event) => setFieldName(event.currentTarget.value)}
              />
              <datalist id="glossary-fields">
                {suggestedFields.map((field) => (
                  <option key={field} value={field} />
                ))}
              </datalist>
              <small id="glossary-field-hint">
                The field must be present in the selected dataset schema.
              </small>
            </label>
            {datasetsQuery.isError && (
              <ErrorState
                error={datasetsQuery.error}
                onRetry={() => void datasetsQuery.refetch()}
              />
            )}
            {mutationError && <p role="alert">{mutationError.message}</p>}
            <div className="form-actions">
              <button
                className="button button-primary"
                disabled={mutationPending}
                type="submit"
              >
                {mutationPending
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : "Add term"}
              </button>
              <button
                className="button button-secondary"
                disabled={mutationPending}
                onClick={() => setFormOpen(false)}
                type="button"
              >
                Cancel
              </button>
            </div>
          </form>
        </Drawer>
      )}
      {canEdit && (
        <Drawer
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open && !deleteMutation.isPending) setDeleteTarget(null);
          }}
          onCloseAutoFocus={restoreFocus}
          title="Delete glossary term"
          description="This removes the definition from the glossary. The linked dataset and its data are unchanged."
        >
          {deleteTarget && (
            <div className="form-stack">
              <p>
                <strong>{deleteTarget.term}</strong>
              </p>
              {deleteMutation.isError && (
                <ErrorState error={deleteMutation.error} />
              )}
              <div className="form-actions">
                <button
                  className="button button-secondary"
                  disabled={deleteMutation.isPending}
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </button>
                <button
                  className="button button-danger"
                  disabled={deleteMutation.isPending}
                  type="button"
                  onClick={() => deleteMutation.mutate(deleteTarget.id)}
                >
                  Confirm delete
                </button>
              </div>
            </div>
          )}
        </Drawer>
      )}
      <section className="dataset-panel" aria-labelledby="glossary-title">
        <header className="dataset-toolbar">
          <div>
            <h2 id="glossary-title">Glossary terms</h2>
            <p>Search terms and definitions across the workspace.</p>
          </div>
          <label className="search-field">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Search glossary</span>
            <input
              placeholder="Search glossary"
              maxLength={255}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </label>
        </header>
        <div
          className="dataset-results"
          aria-busy={selecting || termsQuery.isFetching}
        >
          {selecting || termsQuery.isPending ? (
            <LoadingState label="Loading glossary terms" />
          ) : termsQuery.isError ? (
            <ErrorState
              error={termsQuery.error}
              onRetry={() => void termsQuery.refetch()}
            />
          ) : !result?.data.length ? (
            <EmptyState
              title="No glossary terms found"
              description={
                debouncedSearch
                  ? "No terms match this search."
                  : "Definitions will appear here after an editor adds them."
              }
              action={
                debouncedSearch ? (
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setDebouncedSearch("");
                      setPage(1);
                    }}
                  >
                    Clear search
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <ul className="glossary-terms" aria-label="Glossary terms">
                {result.data.map((item) => (
                  <li key={item.id}>
                    <div>
                      <h3>{item.term}</h3>
                      <p>{item.definition}</p>
                      {item.dataset_id ? (
                        <Link
                          className="table-link"
                          href={`${base}/datasets/${encodeURIComponent(item.dataset_id)}`}
                        >
                          {datasetName(item.dataset_id)}
                          {item.field_name ? ` · ${item.field_name}` : ""}{" "}
                          <ArrowUpRight aria-hidden="true" size={13} />
                        </Link>
                      ) : (
                        <small>Workspace definition</small>
                      )}
                    </div>
                    {canEdit && (
                      <div className="glossary-row-actions">
                        <button
                          className="button button-secondary button-small"
                          type="button"
                          aria-label={`Edit ${item.term}`}
                          onClick={(event) =>
                            openForm(item, event.currentTarget)
                          }
                        >
                          Edit
                        </button>
                        <button
                          className="button button-secondary button-small"
                          type="button"
                          aria-label={`Delete ${item.term}`}
                          onClick={(event) => {
                            trigger.current = event.currentTarget;
                            deleteMutation.reset();
                            setDeleteTarget(item);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <div className="dataset-pager" aria-label="Glossary pagination">
                <button
                  className="button"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => current - 1)}
                  type="button"
                >
                  Previous
                </button>
                <span>
                  Page {result.pagination.page} of{" "}
                  {Math.max(result.pagination.total_pages, 1)}
                </span>
                <button
                  className="button"
                  disabled={page >= result.pagination.total_pages}
                  onClick={() => setPage((current) => current + 1)}
                  type="button"
                >
                  Next
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </Page>
  );
}
