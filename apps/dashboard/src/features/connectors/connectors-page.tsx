"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Boxes,
  Database,
  FileText,
  Globe,
  Radio,
  RefreshCw,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import type { Connector } from "@/lib/api/client";
import { api } from "@/lib/api/client";
import { isConnectorExecutable } from "@/lib/connectors";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./connector-catalog.css";

const categoryIcons: Record<string, typeof Boxes> = {
  api: Globe,
  database: Database,
  file: FileText,
  document: FileText,
  streaming: Radio,
};

const categoryName = (category: string) => category.replaceAll("_", " ");
const statusOptions = {
  all: "All connectors",
  available: "Executable",
  planned: "Planned",
  unavailable: "Unavailable",
} as const;
type Availability = Exclude<keyof typeof statusOptions, "all">;

function availability(connector: Connector): Availability {
  if (isConnectorExecutable(connector)) return "available";
  return connector.status.toLowerCase() === "planned"
    ? "planned"
    : "unavailable";
}

const availabilityMessage: Record<Availability, string> = {
  available: "Can be used to configure a workspace source.",
  planned: "Listed for planning. Source setup is not available.",
  unavailable: "Core does not report support for source setup.",
};

function capabilityLabels(connector: Connector): string[] {
  const { capabilities } = connector;
  const labels = [
    capabilities.test && "Connection test",
    capabilities.discover && "Schema discovery",
    capabilities.preview && "Preview",
    capabilities.full_refresh && "Full refresh",
    capabilities.incremental && !capabilities.webhooks && "Incremental",
    capabilities.webhooks && "Inbound webhook",
    capabilities.files && "File input",
  ];
  return labels.filter((label): label is string => Boolean(label));
}

export function ConnectorsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { accessQuery, workspace, permissions } =
    useWorkspaceScope(workspaceSlug);
  const canRead = Boolean(workspace && permissions.has("connectors.read"));
  const canReadSources = permissions.has("data_sources.read");
  const canCreateSources = permissions.has("data_sources.create");
  const [filter, setFilter] = useState<keyof typeof statusOptions>("all");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const connectorsQuery = useQuery({
    queryKey: queryKeys.connectors,
    queryFn: ({ signal }) => api.connectors(signal),
    enabled: canRead,
  });
  if (!workspace || accessQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading connector access" />
      </Page>
    );
  if (!canRead)
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );

  const connectors = connectorsQuery.data ?? [];
  const categories = Array.from(
    new Set(connectors.map((c) => c.category)),
  ).sort();
  const searchTerm = search.trim().toLowerCase();
  const matches = connectors
    .filter(
      (c) =>
        (filter === "all" || availability(c) === filter) &&
        (!category || c.category === category) &&
        (!searchTerm ||
          [c.name, c.key, c.description ?? "", categoryName(c.category)].some(
            (s) => s.toLowerCase().includes(searchTerm),
          )),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const counts = connectors.reduce(
    (counts, c) => {
      counts[availability(c)] += 1;
      return counts;
    },
    { all: connectors.length, available: 0, planned: 0, unavailable: 0 },
  );
  const clearFilters = () => {
    setFilter("all");
    setCategory("");
    setSearch("");
  };
  return (
    <Page className="connector-catalog-page">
      <header className="connector-catalog-banner">
        <div>
          <div className="connector-catalog-kicker">
            <Boxes aria-hidden="true" size={15} /> Data engineering
          </div>
          <h1>Connectors</h1>
          <p>
            Find a connector Core can use, then configure and test it from a
            workspace source. Planned entries are clearly marked.
          </p>
        </div>
        {canReadSources && (
          <Link
            href={`/w/${encodeURIComponent(workspaceSlug)}/data-sources`}
            className="connector-catalog-next"
          >
            {canCreateSources ? "Configure a data source" : "View data sources"}{" "}
            <ArrowUpRight aria-hidden="true" size={15} />
          </Link>
        )}
      </header>
      {connectorsQuery.isPending ? (
        <LoadingState label="Loading connector registry" />
      ) : connectorsQuery.isError ? (
        <ErrorState
          error={connectorsQuery.error}
          onRetry={() => void connectorsQuery.refetch()}
        />
      ) : connectors.length === 0 ? (
        <EmptyState
          title="No connectors registered"
          description="Core returned an empty connector registry."
        />
      ) : (
        <section
          aria-labelledby="connector-catalog-heading"
          className="connector-catalog"
        >
          <div className="connector-catalog-heading">
            <div>
              <p className="connector-catalog-kicker">Capability registry</p>
              <h2 id="connector-catalog-heading">Find a connector</h2>
            </div>
            <button
              type="button"
              className="button button-secondary"
              disabled={connectorsQuery.isFetching}
              onClick={() => void connectorsQuery.refetch()}
            >
              <RefreshCw aria-hidden="true" size={15} /> Refresh
            </button>
          </div>
          <div
            className="connector-catalog-status"
            aria-label="Filter by availability"
            role="group"
          >
            {(Object.keys(statusOptions) as (keyof typeof statusOptions)[]).map(
              (status) => (
                <button
                  key={status}
                  className="connector-status-tile"
                  type="button"
                  aria-pressed={filter === status}
                  onClick={() => setFilter(status)}
                >
                  <span>{statusOptions[status]}</span>
                  <strong>{counts[status]}</strong>
                </button>
              ),
            )}
          </div>
          <div className="connector-catalog-filters">
            <label>
              <span>Search</span>
              <div className="connector-search-field">
                <Search aria-hidden="true" size={16} />
                <input
                  placeholder="Name, connector key, or description"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </label>
            <label>
              <span>Category</span>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">All categories</option>
                {categories.map((value) => (
                  <option key={value} value={value}>
                    {categoryName(value)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button button-secondary"
              onClick={clearFilters}
              disabled={!search && !category && filter === "all"}
            >
              Clear filters
            </button>
          </div>
          <p className="connector-match-count" role="status">
            {matches.length}{" "}
            {matches.length === 1
              ? "matching connector"
              : "matching connectors"}
          </p>
          {matches.length === 0 ? (
            <EmptyState
              title="No matching connectors"
              description="Change the availability, category or search filters."
            />
          ) : (
            <ul className="connector-cards">
              {matches.map((connector) => {
                const Icon = categoryIcons[connector.category] ?? Boxes;
                const status = availability(connector);
                const capabilities =
                  status === "available" ? capabilityLabels(connector) : [];
                return (
                  <li key={connector.id} className="connector-catalog-card">
                    <article>
                      <div className="connector-card-top">
                        <span className="connector-card-icon">
                          <Icon aria-hidden="true" size={18} />
                        </span>
                        <span
                          className="connector-card-status"
                          data-status={status}
                        >
                          {statusOptions[status]}
                        </span>
                      </div>
                      <h3>{connector.name}</h3>
                      <p className="connector-card-meta">
                        {categoryName(connector.category)}{" "}
                        <span aria-hidden="true">·</span> v{connector.version}
                      </p>
                      <code>{connector.key}</code>
                      {connector.description && <p>{connector.description}</p>}
                      <div className="connector-card-bottom">
                        <p>{availabilityMessage[status]}</p>
                        {capabilities.length > 0 && (
                          <ul aria-label={`Operations for ${connector.name}`}>
                            {capabilities.map((capability) => (
                              <li key={capability}>{capability}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </Page>
  );
}
