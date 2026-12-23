"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText, Search } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type KnowledgeBase } from "@/lib/api/client";
import { KnowledgeWorkspacePicker } from "./knowledge-workspace-picker";

export function DocumentsPage({ workspaceSlug }: { workspaceSlug: string }) {
  return (
    <KnowledgeWorkspacePicker
      workspaceSlug={workspaceSlug}
      title="Documents"
      description="Review document versions, indexing state, and chunk counts recorded by Core. Open a knowledge base to manage its documents."
      scopeNote="Document access is verified by Core."
      render={({ id, selected }) => (
        <DocumentRecords
          key={selected?.id ?? "empty"}
          id={id}
          selected={selected}
        />
      )}
    />
  );
}
function DocumentRecords({
  id,
  selected,
}: {
  id: string;
  selected: KnowledgeBase | null;
}) {
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["knowledge-documents", id, selected?.id],
    queryFn: ({ signal }) =>
      api.knowledgeBaseDocuments(id, selected!.id, signal),
    enabled: Boolean(selected),
  });
  const list = query.data?.items ?? [];
  const phrase = search.trim().toLowerCase();
  const visible = list.filter(
    (row) =>
      !phrase ||
      [row.id, row.storage_object_id, row.status].some((value) =>
        value.toLowerCase().includes(phrase),
      ),
  );
  return (
    <section className="dataset-panel" aria-labelledby="documents-heading">
      <header className="dataset-toolbar">
        <div>
          <h2 id="documents-heading">Document inventory</h2>
          <p>
            Shows up to 100 recent documents you can access. Filters apply to
            this returned list.
          </p>
        </div>
        {selected && (
          <label className="search-field">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Filter visible documents</span>
            <input
              value={search}
              maxLength={100}
              placeholder="Filter by ID or status"
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        )}
      </header>
      <div className="dataset-results">
        {!selected ? (
          <EmptyState
            title="No knowledge base selected"
            description="Choose a base above to load its visible documents."
          />
        ) : query.isPending ? (
          <LoadingState label="Loading documents" />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : !visible.length ? (
          <EmptyState
            title={phrase ? "No matching documents" : "No documents returned"}
            description={
              phrase
                ? "Try another ID or status."
                : "Core did not return visible documents for this base."
            }
            action={
              phrase ? (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => setSearch("")}
                >
                  Clear filter
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <p className="knowledge-picker-note" role="status">
              {visible.length} of {list.length} returned documents shown
            </p>
            <ul
              className="knowledge-picker-records"
              aria-label="Visible documents"
            >
              {visible.map((row) => (
                <li key={row.id}>
                  <div className="knowledge-picker-identity">
                    <span aria-hidden="true">
                      <FileText size={19} />
                    </span>
                    <div>
                      <strong>Document</strong>
                      <code>{row.id}</code>
                    </div>
                  </div>
                  <dl>
                    <div>
                      <dt>Indexing status</dt>
                      <dd>
                        <StatusBadge status={row.status} />
                      </dd>
                    </div>
                    <div>
                      <dt>Version</dt>
                      <dd>{row.version.toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Chunks</dt>
                      <dd>{row.chunk_count.toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Storage object</dt>
                      <dd>
                        <code>{row.storage_object_id}</code>
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
