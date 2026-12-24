"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, GitBranch, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { api, type Dataset, type DatasetLineageNode } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./dataset-inventory.css";
import "./lineage-page.css";

export function LineagePage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions, workspaceQuery, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  if (workspaceQuery.isError || accessQuery.isError)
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
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Checking lineage access" />
      </Page>
    );
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <LineageWorkspace
      key={workspace.id}
      id={workspace.id}
      slug={workspace.slug}
    />
  );
}

function LineageWorkspace({ id, slug }: { id: string; slug: string }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Dataset | null>(null);
  const [edgeType, setEdgeType] = useState("");
  const base = `/w/${encodeURIComponent(slug)}`;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [search]);
  const datasets = useQuery({
    queryKey: queryKeys.datasets(id, page, query),
    queryFn: ({ signal }) => api.datasets(id, { page, search: query, signal }),
  });
  const graph = useQuery({
    queryKey: queryKeys.datasetLineage(id, selected?.id ?? ""),
    queryFn: ({ signal }) => api.datasetLineage(id, selected!.id, signal),
    enabled: Boolean(selected),
  });
  const searching = search.trim() !== query;
  const choices = datasets.data?.data ?? [];
  const current = graph.data;
  const nodes = new Map(current?.nodes.map((node) => [node.id, node]));
  const relationshipOptions = Array.from(
    new Set(current?.edges.map((link) => link.type)),
  ).sort();
  const visible =
    current?.edges.filter((link) => !edgeType || link.type === edgeType) ?? [];
  return (
    <Page className="lineage-console">
      <header className="dataset-inventory-hero lineage-hero">
        <div>
          <p className="dataset-kicker">
            <GitBranch aria-hidden="true" size={17} /> Data management
          </p>
          <h1>Data lineage</h1>
          <p>
            Trace the relationships Core has recorded for a dataset, from its
            source through versions, runs, and column changes where available.
          </p>
          <div className="dataset-hero-actions">
            <Link href={`${base}/datasets`}>Open datasets</Link>
            <Link href={`${base}/data-catalog`}>
              Data catalog <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="dataset-count">
          <span>Trace scope</span>
          <strong>{selected ? selected.name : "One dataset"}</strong>
          <small>
            {selected && graph.isSuccess
              ? `${nodes.size} recorded assets · ${current?.edges.length ?? 0} relationships`
              : "Select a dataset to load recorded relationships"}
          </small>
        </div>
      </header>
      <section
        className="dataset-panel"
        aria-labelledby="lineage-controls-title"
      >
        <header className="dataset-toolbar">
          <div>
            <h2 id="lineage-controls-title">Choose a dataset</h2>
            <p>Core loads lineage only for the dataset you select.</p>
          </div>
          {selected && (
            <Link
              className="button button-secondary"
              href={`${base}/datasets/${encodeURIComponent(selected.id)}#lineage`}
            >
              Open dataset <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          )}
        </header>
        <div className="lineage-picker">
          <label className="form-field">
            <span>Find a dataset</span>
            <span className="search-field">
              <Search size={15} aria-hidden="true" />
              <input
                value={search}
                placeholder="Search datasets"
                maxLength={255}
                onChange={(event) => setSearch(event.target.value)}
              />
            </span>
          </label>
          <label className="form-field">
            <span>Dataset</span>
            <select
              value={selected?.id ?? ""}
              disabled={searching || datasets.isPending || datasets.isError}
              onChange={(event) => {
                const value = event.target.value;
                if (value === selected?.id) return;
                setSelected(
                  choices.find((dataset) => dataset.id === value) ?? null,
                );
                setEdgeType("");
              }}
            >
              <option value="">Choose a dataset</option>
              {selected && !choices.some((item) => selected.id === item.id) && (
                <option value={selected.id}>{selected.name} (selected)</option>
              )}
              {choices.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {searching || datasets.isPending ? (
          <div className="lineage-state">
            <LoadingState label="Loading dataset choices" />
          </div>
        ) : datasets.isError ? (
          <div className="lineage-state">
            <ErrorState
              error={datasets.error}
              onRetry={() => void datasets.refetch()}
            />
          </div>
        ) : !choices.length ? (
          <p className="lineage-message" role="status">
            {query
              ? "No datasets match this search."
              : "No datasets are registered in this workspace."}
          </p>
        ) : (
          datasets.data &&
          datasets.data.pagination.total_pages > 1 && (
            <nav className="dataset-pager" aria-label="Dataset picker pages">
              <span>
                Page {page} of {datasets.data.pagination.total_pages}
              </span>
              <div>
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </button>
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={page >= datasets.data.pagination.total_pages}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            </nav>
          )
        )}
      </section>
      <section
        className="dataset-panel"
        aria-labelledby="lineage-results-title"
      >
        <header className="dataset-toolbar">
          <div>
            <h2 id="lineage-results-title">Recorded relationships</h2>
            <p>
              Each connection is returned by Core, not inferred in the
              dashboard.
            </p>
          </div>
          {relationshipOptions.length > 1 && (
            <label className="form-field">
              <span>Relationship</span>
              <select
                value={edgeType}
                onChange={(event) => setEdgeType(event.target.value)}
              >
                <option value="">All relationships</option>
                {relationshipOptions.map((type) => (
                  <option key={type} value={type}>
                    {relationName(type)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>
        <div className="dataset-results">
          {!selected ? (
            <EmptyState
              title="No dataset selected"
              description="Choose a dataset above to load its lineage."
            />
          ) : graph.isPending ? (
            <LoadingState label="Loading recorded lineage" />
          ) : graph.isError ? (
            <ErrorState
              error={graph.error}
              onRetry={() => void graph.refetch()}
            />
          ) : !current?.edges.length ? (
            <EmptyState
              title="No relationships recorded"
              description="Core returned the dataset but no recorded lineage connections."
            />
          ) : (
            <>
              {current.truncated && (
                <p className="lineage-message" role="status">
                  Core returned a limited graph. Older versions or runs may not
                  be shown.
                </p>
              )}
              <p className="lineage-message" role="status">
                {visible.length} of {current.edges.length} relationships shown
              </p>
              <ol className="lineage-edges" aria-label="Recorded lineage">
                {visible.map((link, index) => (
                  <li
                    key={`${link.source}:${link.target}:${link.type}:${index}`}
                  >
                    <Asset
                      node={nodes.get(link.source)}
                      fallback={link.source}
                    />
                    <span className="lineage-relation">
                      <ArrowRight aria-hidden="true" size={16} />
                      {relationName(link.type)}
                    </span>
                    <Asset
                      node={nodes.get(link.target)}
                      fallback={link.target}
                    />
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </section>
    </Page>
  );
}

function Asset({
  node,
  fallback,
}: {
  node: DatasetLineageNode | undefined;
  fallback: string;
}) {
  return (
    <div className="lineage-asset">
      <span>{node?.type.replaceAll("_", " ") ?? "Unknown asset"}</span>
      <strong>{node?.label ?? fallback}</strong>
      {node?.publication_status && (
        <small>{node.publication_status.replaceAll("_", " ")}</small>
      )}
    </div>
  );
}

function relationName(kind: string) {
  const names: Record<string, string> = {
    source: "Source of",
    version_of: "Version of",
    produced: "Produced",
    has_manifest: "Has manifest",
  };
  return names[kind] ?? kind.replaceAll("_", " ");
}
