"use client";

import { useQuery } from "@tanstack/react-query";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { api, type KnowledgeBase } from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import {
  IndexingJobList,
  needsJobPolling,
  useRefreshAfterIndexing,
} from "./indexing-state";
import { KnowledgeWorkspacePicker } from "./knowledge-workspace-picker";
import "./embeddings-page.css";

export function EmbeddingsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { permissions } = useWorkspaceScope(workspaceSlug);
  return (
    <KnowledgeWorkspacePicker
      workspaceSlug={workspaceSlug}
      title="Embeddings"
      detailTab="embeddings"
      description="Review the configured embedding model and actual indexing jobs. A saved index does not establish provider availability."
      scopeNote="Jobs are limited to the documents you can access."
      render={({ id, selected }) => (
        <EmbeddingRecords
          key={selected?.id ?? "none"}
          id={id}
          selected={selected}
          canUpdate={permissions.has("datasets.update")}
        />
      )}
    />
  );
}
function EmbeddingRecords({
  id,
  selected,
  canUpdate,
}: {
  id: string;
  selected: KnowledgeBase | null;
  canUpdate: boolean;
}) {
  const kb = selected?.id ?? "";
  const jobs = useQuery({
    queryKey: ["knowledge-jobs", id, kb],
    queryFn: ({ signal }) => api.knowledgeBaseJobs(id, kb, signal),
    enabled: Boolean(kb),
    refetchInterval: (query) =>
      query.state.data?.items.some(needsJobPolling) ? 2000 : false,
  });
  const documents = useQuery({
    queryKey: ["knowledge-documents", id, kb],
    queryFn: ({ signal }) => api.knowledgeBaseDocuments(id, kb, signal),
    enabled: Boolean(kb) && canUpdate,
  });
  useRefreshAfterIndexing(id, kb, jobs.data?.items);
  return (
    <section className="dataset-panel" aria-labelledby="embedding-jobs-heading">
      {selected && (
        <dl className="embedding-model" aria-label="Embedding configuration">
          <div>
            <dt>Provider</dt>
            <dd>
              {selected.provider === "ollama"
                ? "Local (Ollama)"
                : selected.provider === "openai"
                  ? "OpenAI"
                  : selected.provider}
            </dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>{selected.model}</dd>
          </div>
          <div>
            <dt>Dimensions</dt>
            <dd>{selected.dimension.toLocaleString()}</dd>
          </div>
          <div>
            <dt>External authorization</dt>
            <dd>
              {selected.external_embedding_authorized
                ? "Granted for this base"
                : "Not granted"}
            </dd>
          </div>
        </dl>
      )}
      <header className="dataset-toolbar">
        <div>
          <h2 id="embedding-jobs-heading">Indexing jobs</h2>
          <p>Shows up to 100 jobs returned by Core, in most recent order.</p>
        </div>
        {selected && (
          <button
            className="button button-secondary button-small"
            type="button"
            disabled={jobs.isFetching}
            onClick={() => void jobs.refetch()}
          >
            Refresh jobs
          </button>
        )}
      </header>
      <div className="dataset-results">
        {!selected ? (
          <EmptyState
            title="No knowledge base selected"
            description="Choose a base to inspect its embedding configuration and jobs."
          />
        ) : jobs.isPending ? (
          <LoadingState label="Loading indexing jobs" />
        ) : jobs.isError ? (
          <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
        ) : !jobs.data?.items.length ? (
          <EmptyState
            title="No indexing jobs returned"
            description="Core did not return any visible indexing jobs for this base."
          />
        ) : (
          <IndexingJobList
            id={id}
            kb={kb}
            jobs={jobs.data.items}
            documents={documents.data?.items ?? []}
            canUpdate={canUpdate}
          />
        )}
      </div>
    </section>
  );
}
