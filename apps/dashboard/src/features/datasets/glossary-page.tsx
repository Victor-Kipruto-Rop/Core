"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { api, type GlossaryTerm } from "@/lib/api/client";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function GlossaryPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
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
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const datasetsQuery = useQuery({
    queryKey: queryKeys.datasets(workspace?.id ?? workspaceSlug, 1),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.datasets(workspace.id, { page: 1, pageSize: 100, signal });
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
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
      await invalidateTerms();
    },
    onError: (error) => notify.fromError(error),
  });

  if (!workspace) {
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  }
  if (!permissions.has("datasets.read")) {
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  }

  const mutationPending =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;
  const mutationError =
    createMutation.error ?? updateMutation.error ?? deleteMutation.error;
  const termError = submitted && !term.trim() ? "Enter a glossary term." : null;
  const definitionError =
    submitted && !definition.trim() ? "Enter a definition." : null;
  const datasetName = (id: string | null) =>
    datasetsQuery.data?.data.find((dataset) => dataset.id === id)?.name ??
    "Linked dataset";

  return (
    <Page>
      <PageHeader
        title="Business glossary"
        description="Define shared business terms and link them to datasets or schema fields in this workspace."
      />
      {permissions.has("datasets.update") && (
        <Section
          title={editing ? "Edit glossary term" : "Add a glossary term"}
          description="Terms are unique within this workspace. Field links must exist in the selected dataset schema."
        >
          <form
            className="form-stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              setSubmitted(true);
              if (!term.trim() || !definition.trim()) return;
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
                {(datasetsQuery.data?.data ?? []).map((dataset) => (
                  <option key={dataset.id} value={dataset.id}>
                    {dataset.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Schema field (optional)</span>
              <input
                disabled={!datasetId}
                aria-describedby="glossary-field-hint"
                maxLength={255}
                value={fieldName}
                onChange={(event) => setFieldName(event.currentTarget.value)}
              />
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
              {editing && (
                <button
                  className="button"
                  disabled={mutationPending}
                  onClick={() => setEditing(null)}
                  type="button"
                >
                  Cancel edit
                </button>
              )}
            </div>
          </form>
        </Section>
      )}
      <Section title="Glossary terms">
        <label className="form-field">
          <span>Search glossary</span>
          <input
            maxLength={255}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </label>
        {termsQuery.isPending ? (
          <LoadingState label="Loading glossary terms" />
        ) : termsQuery.isError ? (
          <ErrorState
            error={termsQuery.error}
            onRetry={() => void termsQuery.refetch()}
          />
        ) : termsQuery.data.data.length === 0 ? (
          <EmptyState
            title="No glossary terms found"
            description={
              debouncedSearch
                ? "No terms match this search."
                : "Add shared definitions for business concepts used by this workspace."
            }
          />
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Term</th>
                    <th scope="col">Definition</th>
                    <th scope="col">Linked asset</th>
                    {permissions.has("datasets.update") && (
                      <th scope="col">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {termsQuery.data.data.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.term}</th>
                      <td>{item.definition}</td>
                      <td>
                        {item.dataset_id ? (
                          <Link
                            href={`/w/${encodeURIComponent(workspaceSlug)}/datasets/${encodeURIComponent(item.dataset_id)}`}
                          >
                            {datasetName(item.dataset_id)}
                            {item.field_name ? ` · ${item.field_name}` : ""}
                          </Link>
                        ) : (
                          "Workspace glossary"
                        )}
                      </td>
                      {permissions.has("datasets.update") && (
                        <td>
                          <div className="form-actions">
                            <button
                              className="button"
                              disabled={mutationPending}
                              onClick={() => setEditing(item)}
                              type="button"
                            >
                              Edit
                            </button>
                            <button
                              className="button"
                              disabled={mutationPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete the glossary term “${item.term}”?`,
                                  )
                                ) {
                                  deleteMutation.mutate(item.id);
                                }
                              }}
                              type="button"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="form-actions" aria-label="Glossary pagination">
              <button
                className="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
                type="button"
              >
                Previous
              </button>
              <span>
                Page {termsQuery.data.pagination.page} of{" "}
                {Math.max(termsQuery.data.pagination.total_pages, 1)}
              </span>
              <button
                className="button"
                disabled={page >= termsQuery.data.pagination.total_pages}
                onClick={() => setPage((current) => current + 1)}
                type="button"
              >
                Next
              </button>
            </div>
          </>
        )}
      </Section>
    </Page>
  );
}
