"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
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
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./dataset-inventory.css";
import "./catalog-page.css";

type Filters = {
  search: string;
  businessDomain: string;
  classification: string;
};
const blank: Filters = { search: "", businessDomain: "", classification: "" };
const classifications = ["public", "internal", "confidential", "restricted"];

export function CatalogPage({ workspaceSlug }: { workspaceSlug: string }) {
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
        <LoadingState label="Checking catalog access" />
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
    <CatalogResults
      key={workspace.id}
      id={workspace.id}
      slug={workspace.slug}
    />
  );
}

function CatalogResults({ id, slug }: { id: string; slug: string }) {
  const [input, setInput] = useState(blank);
  const [applied, setApplied] = useState(blank);
  const [page, setPage] = useState(1);
  const base = `/w/${encodeURIComponent(slug)}`;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = {
        ...input,
        search: input.search.trim(),
        businessDomain: input.businessDomain.trim(),
      };
      setApplied(next);
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [input]);
  const searching =
    input.search.trim() !== applied.search ||
    input.classification !== applied.classification ||
    input.businessDomain.trim() !== applied.businessDomain;
  const result = useQuery({
    queryKey: [
      ...queryKeys.datasets(id, page, applied.search),
      {
        classification: applied.classification,
        businessDomain: applied.businessDomain,
      },
    ],
    queryFn: ({ signal }) => api.datasets(id, { page, ...applied, signal }),
  });
  const response = result.data;
  const filtered = Boolean(
    applied.search || applied.classification || applied.businessDomain,
  );
  const hasFilter = Boolean(
    input.search || input.classification || input.businessDomain,
  );
  const clear = () => {
    setInput(blank);
    setApplied(blank);
    setPage(1);
  };
  return (
    <Page className="catalog-page">
      <header className="dataset-inventory-hero catalog-hero">
        <div>
          <p className="dataset-kicker">
            <Layers3 aria-hidden="true" size={16} /> Data management
          </p>
          <h1>Data catalog</h1>
          <p>
            Find workspace datasets by business context, classification, or a
            known schema field. Open an entry to review its registered metadata
            and versions.
          </p>
          <nav className="dataset-hero-actions" aria-label="Related data pages">
            <Link href={`${base}/data-catalog/glossary`}>
              <BookOpen aria-hidden="true" size={16} /> Business glossary
            </Link>
            <Link href={`${base}/datasets`}>Dataset inventory</Link>
          </nav>
        </div>
        <div className="dataset-count">
          <span>{filtered ? "Matching datasets" : "Catalog datasets"}</span>
          <strong>
            {searching || result.isPending || result.isError
              ? "—"
              : (response?.pagination.total_items.toLocaleString() ?? "—")}
          </strong>
          <small>
            {result.isError ? "Count unavailable" : "Workspace metadata only"}
          </small>
        </div>
      </header>
      <section
        className="dataset-panel"
        aria-labelledby="catalog-results-title"
      >
        <header className="dataset-toolbar">
          <div>
            <h2 id="catalog-results-title">Explore catalog entries</h2>
            <p>
              Filters combine across the workspace, not just the current page.
            </p>
          </div>
          {hasFilter && (
            <button
              className="button button-secondary button-small"
              type="button"
              onClick={clear}
            >
              Clear filters
            </button>
          )}
        </header>
        <div className="catalog-filters">
          <label className="form-field">
            <span>Search catalog</span>
            <span className="search-field">
              <Search size={15} aria-hidden="true" />
              <input
                value={input.search}
                maxLength={255}
                placeholder="Names, metadata, or schema fields"
                onChange={(e) => setInput({ ...input, search: e.target.value })}
              />
            </span>
          </label>
          <label className="form-field">
            <span>Classification</span>
            <select
              value={input.classification}
              onChange={(e) =>
                setInput({ ...input, classification: e.target.value })
              }
            >
              <option value="">All classifications</option>
              {classifications.map((value) => (
                <option key={value} value={value}>
                  {value[0].toUpperCase() + value.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Business domain</span>
            <input
              value={input.businessDomain}
              maxLength={255}
              placeholder="Exact domain label"
              onChange={(e) =>
                setInput({ ...input, businessDomain: e.target.value })
              }
            />
          </label>
        </div>
        <div
          className="dataset-results"
          aria-busy={searching || result.isFetching}
        >
          {searching || result.isPending ? (
            <LoadingState label="Searching the data catalog" />
          ) : result.isError ? (
            <ErrorState
              error={result.error}
              onRetry={() => void result.refetch()}
            />
          ) : response?.data.length ? (
            <>
              <ul className="catalog-entries" aria-label="Catalog entries">
                {response.data.map((row) => (
                  <li key={row.id}>
                    <div className="catalog-entry-heading">
                      <Link
                        className="table-link"
                        href={`${base}/datasets/${encodeURIComponent(row.id)}`}
                      >
                        {row.name} <ArrowUpRight aria-hidden="true" size={13} />
                      </Link>
                      <span className="catalog-classification">
                        {row.classification ?? "Unclassified"}
                      </span>
                    </div>
                    <p>{row.description || "No description recorded."}</p>
                    <dl>
                      <div>
                        <dt>Business domain</dt>
                        <dd>{row.business_domain || "Not assigned"}</dd>
                      </div>
                      <div>
                        <dt>Storage layer</dt>
                        <dd>{row.storage_layer}</dd>
                      </div>
                    </dl>
                    {row.catalog_tags.length > 0 && (
                      <ul className="catalog-tags" aria-label="Catalog tags">
                        {row.catalog_tags.map((tag, i) => (
                          <li key={`${tag}-${i}`}>{tag}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              {response.pagination.total_pages > 1 && (
                <nav className="dataset-pager" aria-label="Catalog pages">
                  <span>
                    Page {page} of {response.pagination.total_pages}
                  </span>
                  <div>
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={page === 1}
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
                filtered
                  ? "No matching catalog entries"
                  : "No datasets in the catalog"
              }
              description={
                filtered
                  ? "Try another search or clear the filters."
                  : "Entries appear when a workspace dataset is registered."
              }
              action={
                filtered ? (
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={clear}
                  >
                    Show all entries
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
