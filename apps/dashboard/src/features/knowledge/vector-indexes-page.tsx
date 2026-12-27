"use client";

import { useQuery } from "@tanstack/react-query";
import { CircleHelp, Database, RefreshCw } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { api, type KnowledgeBase } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { useWorkspaceScope } from "../workspaces/hooks";
import { useRefreshAfterIndexing, needsJobPolling } from "./indexing-state";
import { KnowledgeWorkspacePicker } from "./knowledge-workspace-picker";
import "./vector-indexes-page.css";

export function VectorIndexesPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { permissions } = useWorkspaceScope(workspaceSlug);
  return (
    <KnowledgeWorkspacePicker
      workspaceSlug={workspaceSlug}
      title="Vector indexes"
      detailTab="vector-index"
      description="Inspect the vector model, dimensions and indexed points you can access. Collection and snapshot controls remain in the knowledge base."
      scopeNote="Point counts respect your document permissions."
      render={({ id, selected }) => (
        <IndexRecords
          key={selected?.id ?? "empty"}
          id={id}
          selected={selected}
          showSnapshots={
            permissions.has("members.update") &&
            permissions.has("datasets.update")
          }
        />
      )}
    />
  );
}
function IndexRecords({
  id,
  selected,
  showSnapshots,
}: {
  id: string;
  selected: KnowledgeBase | null;
  showSnapshots: boolean;
}) {
  const kb = selected?.id ?? "";
  const stats = useQuery({
    queryKey: ["knowledge-index-stats", id, kb],
    queryFn: ({ signal }) => api.knowledgeBaseIndexStats(id, kb, signal),
    enabled: Boolean(kb),
  });
  const jobs = useQuery({
    queryKey: ["knowledge-jobs", id, kb],
    queryFn: ({ signal }) => api.knowledgeBaseJobs(id, kb, signal),
    enabled: Boolean(kb),
    refetchInterval: (query) =>
      query.state.data?.items.some(needsJobPolling) ? 2000 : false,
  });
  const snapshots = useQuery({
    queryKey: ["knowledge-snapshots", id, kb],
    queryFn: ({ signal }) => api.knowledgeBaseSnapshots(id, kb, signal),
    enabled: Boolean(kb) && showSnapshots,
  });
  useRefreshAfterIndexing(id, kb, jobs.data?.items);
  const refresh = () => {
    void Promise.all([
      stats.refetch(),
      jobs.refetch(),
      ...(showSnapshots ? [snapshots.refetch()] : []),
    ]);
  };
  const points = stats.data?.point_count;
  return (
    <section className="dataset-panel" aria-labelledby="vector-inventory-title">
      <header className="dataset-toolbar">
        <div>
          <h2 id="vector-inventory-title">Index details</h2>
          <p>
            A point usually represents an embedded chunk. Counts are not
            document totals.
          </p>
        </div>
        {selected && (
          <button
            className="button button-secondary button-small"
            type="button"
            onClick={refresh}
            disabled={stats.isFetching}
          >
            <RefreshCw size={14} aria-hidden="true" /> Refresh index
          </button>
        )}
      </header>
      <div className="dataset-results">
        {!selected ? (
          <EmptyState
            title="No knowledge base selected"
            description="Choose a base to load its scoped vector index."
          />
        ) : stats.isPending ? (
          <LoadingState label="Loading vector index" />
        ) : stats.isError ? (
          <ErrorState
            error={stats.error}
            onRetry={() => void stats.refetch()}
          />
        ) : (
          stats.data && (
            <>
              <dl className="vector-index-details">
                <div>
                  <dt>
                    <Database size={15} aria-hidden="true" /> Accessible vector
                    points
                  </dt>
                  <dd>{points?.toLocaleString() ?? "Unavailable"}</dd>
                </div>
                <div>
                  <dt>Provider</dt>
                  <dd>
                    {stats.data.provider === "ollama"
                      ? "Local (Ollama)"
                      : stats.data.provider === "openai"
                        ? "OpenAI"
                        : stats.data.provider}
                  </dd>
                </div>
                <div>
                  <dt>Embedding model</dt>
                  <dd>{stats.data.model}</dd>
                </div>
                <div>
                  <dt>Dimensions</dt>
                  <dd>{stats.data.dimension.toLocaleString()}</dd>
                </div>
              </dl>
              {points === 0 && (
                <p className="vector-index-note">
                  <CircleHelp size={16} aria-hidden="true" /> No vector points
                  are visible to your account for this base.
                </p>
              )}
            </>
          )
        )}
        {selected && showSnapshots && (
          <div className="vector-snapshots">
            <h3>Recorded snapshots</h3>
            <p>
              Shows up to 100 recent snapshots. Open the selected base to manage
              them.
            </p>
            {snapshots.isPending ? (
              <LoadingState label="Loading snapshots" />
            ) : snapshots.isError ? (
              <ErrorState
                error={snapshots.error}
                onRetry={() => void snapshots.refetch()}
              />
            ) : !snapshots.data?.items.length ? (
              <p>No snapshot records returned.</p>
            ) : (
              <ul aria-label="Recorded snapshots">
                {snapshots.data.items.map((item) => (
                  <li key={item.id}>
                    <strong>{item.snapshot_name}</strong>
                    <time dateTime={item.created_at}>
                      {formatDate(item.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
