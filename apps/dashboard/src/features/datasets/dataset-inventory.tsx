"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Database,
  Layers3,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { formatBytes, formatCount, formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./dataset-inventory.css";

export function DatasetInventory({ workspaceSlug }: { workspaceSlug: string }) {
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
        <LoadingState label="Checking dataset access" />
      </Page>
    );
  }
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <Inventory
      key={workspace.id}
      workspaceId={workspace.id}
      slug={workspace.slug}
      canReadSources={permissions.has("data_sources.read")}
    />
  );
}

function Inventory({
  workspaceId,
  slug,
  canReadSources,
}: {
  workspaceId: string;
  slug: string;
  canReadSources: boolean;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const base = `/w/${encodeURIComponent(slug)}`;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [search]);
  const result = useQuery({
    queryKey: [...queryKeys.datasets(workspaceId, page, query), { status }],
    queryFn: ({ signal }) =>
      api.datasets(workspaceId, { page, search: query, status, signal }),
  });
  const searching = search.trim() !== query;
  const response = result.data;
  const reset = () => {
    setSearch("");
    setQuery("");
    setStatus("");
    setPage(1);
  };
  const filtered = Boolean(status || query);

  return (
    <Page className="dataset-inventory">
      <header className="dataset-inventory-hero">
        <div>
          <p className="dataset-kicker">
            <Database aria-hidden="true" size={16} /> Data management
          </p>
          <h1>Datasets</h1>
          <p>
            Inspect the data assets registered in this workspace. Check their
            storage layer, record count, and version history without exposing
            raw records here.
          </p>
          <div className="dataset-hero-actions">
            <Link href={`${base}/data-catalog`}>
              <Layers3 size={17} aria-hidden="true" /> Open data catalog{" "}
              <ArrowUpRight aria-hidden="true" size={14} />
            </Link>
            {canReadSources && (
              <Link href={`${base}/data-sources`}>View data sources</Link>
            )}
          </div>
        </div>
        <div className="dataset-count">
          <span>{filtered ? "Matching datasets" : "Workspace datasets"}</span>
          <strong>
            {searching || result.isPending || result.isError
              ? "—"
              : (response?.pagination.total_items.toLocaleString() ?? "—")}
          </strong>
          <small>
            {result.isError ? "Count unavailable" : "Metadata inventory"}
          </small>
        </div>
      </header>
      <section
        className="dataset-panel"
        aria-labelledby="dataset-inventory-heading"
      >
        <header className="dataset-toolbar">
          <div>
            <h2 id="dataset-inventory-heading">Dataset inventory</h2>
            <p>Searches and status filters apply across the workspace.</p>
          </div>
          <div className="dataset-filters">
            <label className="search-field">
              <Search aria-hidden="true" size={16} />
              <span className="sr-only">Search datasets</span>
              <input
                value={search}
                maxLength={255}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search datasets"
              />
            </label>
            <label>
              <span className="sr-only">Dataset status</span>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                <option value="registered">Registered</option>
                <option value="ready">Ready</option>
              </select>
            </label>
            {(search || status) && (
              <button
                className="button button-secondary button-small"
                type="button"
                onClick={reset}
              >
                Clear filters
              </button>
            )}
          </div>
        </header>
        <div
          className="dataset-results"
          aria-busy={searching || result.isFetching}
        >
          {searching || result.isPending ? (
            <LoadingState
              label={
                filtered || searching
                  ? "Looking for datasets"
                  : "Loading datasets"
              }
            />
          ) : result.isError ? (
            <ErrorState
              error={result.error}
              onRetry={() => void result.refetch()}
            />
          ) : response?.data.length ? (
            <>
              <ul className="dataset-list" aria-label="Datasets">
                {response.data.map((dataset) => (
                  <li key={dataset.id}>
                    <div className="dataset-name">
                      <span aria-hidden="true">
                        <Database size={19} />
                      </span>
                      <div>
                        <Link
                          className="table-link"
                          href={`${base}/datasets/${encodeURIComponent(dataset.id)}`}
                        >
                          {dataset.name}{" "}
                          <ArrowUpRight aria-hidden="true" size={13} />
                        </Link>
                        {dataset.description && <p>{dataset.description}</p>}
                      </div>
                    </div>
                    <dl className="dataset-details">
                      <div>
                        <dt>Status</dt>
                        <dd>
                          <StatusBadge status={dataset.status} />
                        </dd>
                      </div>
                      <div>
                        <dt>Layer / type</dt>
                        <dd>
                          {dataset.storage_layer.replaceAll("_", " ")} /{" "}
                          {dataset.dataset_type.replaceAll("_", " ")}
                        </dd>
                      </div>
                      <div>
                        <dt>Records / size</dt>
                        <dd>
                          {formatCount(dataset.record_count)} /{" "}
                          {formatBytes(dataset.size_bytes)}
                        </dd>
                      </div>
                      <div>
                        <dt>Updated</dt>
                        <dd>
                          <time dateTime={dataset.updated_at}>
                            {formatDate(dataset.updated_at)}
                          </time>
                        </dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
              {response.pagination.total_pages > 1 && (
                <nav className="dataset-pager" aria-label="Dataset pages">
                  <span>
                    Page {page} of {response.pagination.total_pages}
                  </span>
                  <div>
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      <ChevronLeft size={14} aria-hidden="true" /> Previous
                    </button>
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={page >= response.pagination.total_pages}
                      onClick={() => setPage(page + 1)}
                    >
                      Next <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </nav>
              )}
            </>
          ) : (
            <EmptyState
              title={
                filtered ? "No matching datasets" : "No datasets registered"
              }
              description={
                filtered
                  ? "Adjust the search or clear your filters."
                  : "Dataset metadata appears after a supported ingestion or processing workflow creates it."
              }
              action={
                filtered ? (
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={reset}
                  >
                    Show all datasets
                  </button>
                ) : undefined
              }
            />
          )}
        </div>
      </section>
    </Page>
  );
}
