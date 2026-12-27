"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import { resourceSections, type ResourceSection } from "./sections";
import "./workspace-resources.css";

type Row = { id: string; cells: ReactNode[] };
type TableView = { columns: string[]; rows: Row[]; note?: string };
const number = new Intl.NumberFormat();
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});

function date(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "Not recorded";
}

const inventory = [
  "members",
  "roles",
  "api-keys",
  "credentials",
  "service-accounts",
] as const;
type Inventory = (typeof inventory)[number];
function isInventory(section: ResourceSection): section is Inventory {
  return (inventory as readonly ResourceSection[]).includes(section);
}

export async function loadInventory(
  section: Inventory,
  workspaceId: string,
  signal: AbortSignal,
): Promise<TableView> {
  switch (section) {
    case "members":
      return {
        columns: ["Member", "Email", "Role", "Status", "Joined"],
        rows: (await api.workspaceMembers(workspaceId, signal)).map((item) => ({
          id: item.id,
          cells: [
            item.display_name,
            item.email,
            item.role_key,
            <StatusBadge key="status" status={item.status} />,
            date(item.joined_at),
          ],
        })),
      };
    case "roles":
      return {
        columns: ["Role", "Identifier", "Description", "Type"],
        rows: (await api.roles(workspaceId, signal)).data.map((item) => ({
          id: item.id,
          cells: [
            item.name,
            item.key,
            item.description ?? "No description",
            item.is_system_role ? "System" : "Workspace",
          ],
        })),
      };
    case "api-keys":
      return {
        columns: [
          "Key",
          "Prefix",
          "Permissions",
          "Status",
          "Expires",
          "Last used",
        ],
        rows: (await api.workspaceApiKeys(workspaceId, signal)).map((item) => ({
          id: item.id,
          cells: [
            item.name,
            <code key="prefix">{item.key_prefix}</code>,
            item.permission_keys.join(", ") || "None",
            <StatusBadge key="status" status={item.status} />,
            date(item.expires_at),
            date(item.last_used_at),
          ],
        })),
      };
    case "credentials":
      return {
        columns: ["Credential", "Type", "Status"],
        rows: (await api.credentialMetadata(workspaceId, signal)).map(
          (item) => ({
            id: item.id,
            cells: [
              item.name,
              item.credential_type,
              <StatusBadge key="status" status={item.status} />,
            ],
          }),
        ),
      };
    case "service-accounts":
      return {
        columns: ["Account", "Client ID", "Permissions", "Status"],
        rows: (await api.workspaceServiceAccounts(workspaceId, signal)).map(
          (item) => ({
            id: item.id,
            cells: [
              item.name,
              item.external_client_id ?? "Not linked",
              item.permission_keys.join(", ") || "None",
              <StatusBadge key="status" status={item.status} />,
            ],
          }),
        ),
      };
  }
}

type ScopedSection = Exclude<ResourceSection, Inventory>;
async function loadResource(
  section: ScopedSection,
  workspaceId: string,
  resourceId: string,
  signal: AbortSignal,
): Promise<TableView> {
  switch (section) {
    case "schedules":
      return {
        columns: ["Schedule", "Time zone", "Next run", "State"],
        rows: (
          await api.pipelineSchedules(workspaceId, resourceId, signal)
        ).map((item) => ({
          id: item.id,
          cells: [
            item.cron_expression ?? item.schedule_type,
            item.timezone,
            date(item.next_run_at),
            <StatusBadge
              key="status"
              status={item.enabled ? "active" : "disabled"}
            />,
          ],
        })),
      };
    case "lineage": {
      const graph = await api.datasetLineage(workspaceId, resourceId, signal);
      const nodes = new Map(graph.nodes.map((node) => [node.id, node.label]));
      return {
        columns: ["From", "Relationship", "To"],
        rows: graph.edges.map((edge, index) => ({
          id: `${edge.source}:${edge.target}:${index}`,
          cells: [
            nodes.get(edge.source) ?? edge.source,
            edge.type,
            nodes.get(edge.target) ?? edge.target,
          ],
        })),
        note: graph.truncated
          ? "Core limited the lineage response. This is not the complete graph."
          : undefined,
      };
    }
    case "documents": {
      const result = await api.knowledgeBaseDocuments(
        workspaceId,
        resourceId,
        signal,
      );
      return {
        columns: ["Document ID", "Version", "Chunks", "Status"],
        rows: result.items.map((item) => ({
          id: item.id,
          cells: [
            item.id,
            item.version,
            number.format(item.chunk_count),
            <StatusBadge key="status" status={item.status} />,
          ],
        })),
        note: "Shows up to 100 recent documents you can access.",
      };
    }
    case "embeddings": {
      const [model, jobs] = await Promise.all([
        api.knowledgeBase(workspaceId, resourceId, signal),
        api.knowledgeBaseJobs(workspaceId, resourceId, signal),
      ]);
      return {
        columns: ["Indexing job", "Chunks processed", "Status"],
        rows: jobs.items.map((item) => ({
          id: item.id,
          cells: [
            item.id,
            `${item.processed_chunks} / ${item.total_chunks}`,
            <StatusBadge key="status" status={item.status} />,
          ],
        })),
        note: `${model.model} · ${model.provider} · ${model.dimension} dimensions`,
      };
    }
    case "vector-indexes": {
      const result = await api.knowledgeBaseIndexStats(
        workspaceId,
        resourceId,
        signal,
      );
      return {
        columns: ["Provider", "Model", "Dimensions", "Visible points"],
        rows: [
          {
            id: resourceId,
            cells: [
              result.provider,
              result.model,
              result.dimension,
              number.format(result.point_count),
            ],
          },
        ],
      };
    }
    case "usage": {
      const result = await api.knowledgeBaseUsage(
        workspaceId,
        resourceId,
        signal,
      );
      return {
        columns: [
          "Month to date (workspace)",
          "Estimated tokens",
          "Estimated spend",
          "Monthly token limit",
        ],
        rows: [
          {
            id: resourceId,
            cells: [
              "Current month",
              number.format(result.month_to_date.estimated_input_tokens),
              money.format(result.month_to_date.estimated_cost_micros / 1e6),
              number.format(result.quota.monthly_token_limit),
            ],
          },
        ],
        note: "Workspace estimates are not charges or guaranteed provider totals.",
      };
    }
  }
}

function Records({ view, title }: { view: TableView; title: string }) {
  return (
    <>
      {view.note && <p className="core-resource-note">{view.note}</p>}
      {view.rows.length ? (
        <div
          className="core-resource-scroll"
          tabIndex={0}
          role="region"
          aria-label={`${title} records`}
        >
          <table className="core-resource-table">
            <thead>
              <tr>
                {view.columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.id}>
                  {row.cells.map((cell, index) =>
                    index === 0 ? (
                      <th key={view.columns[index]} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={view.columns[index]}>{cell}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          title={`No ${title.toLowerCase()} to show`}
          description="Core did not return any records for this selection."
        />
      )}
    </>
  );
}

function ScopedRecords({
  section,
  workspaceId,
  prefix,
}: {
  section: ScopedSection;
  workspaceId: string;
  prefix: string;
}) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState("");
  const mode =
    section === "schedules"
      ? "pipelines"
      : section === "lineage"
        ? "datasets"
        : "knowledge-bases";
  const label =
    mode === "pipelines"
      ? "Pipeline"
      : mode === "datasets"
        ? "Dataset"
        : "Knowledge base";
  const resources = useQuery({
    queryKey: ["workspace", workspaceId, "sidebar-source", mode, page],
    queryFn: async ({ signal }) => {
      if (mode === "knowledge-bases") {
        const response = await api.knowledgeBases(
          workspaceId,
          signal,
          (page - 1) * 25,
        );
        return { items: response.items, pages: Math.ceil(response.total / 25) };
      }
      const response = await api[mode](workspaceId, { page, signal });
      return { items: response.data, pages: response.pagination.total_pages };
    },
  });
  const id = resources.data?.items.some((item) => item.id === selected)
    ? selected
    : "";
  const result = useQuery({
    queryKey: ["workspace", workspaceId, "sidebar-records", section, id],
    queryFn: ({ signal }) => loadResource(section, workspaceId, id, signal),
    enabled: Boolean(id),
  });
  const detail = !id
    ? null
    : section === "schedules"
      ? `${prefix}/pipelines/${encodeURIComponent(id)}#schedules`
      : section === "lineage"
        ? `${prefix}/datasets/${encodeURIComponent(id)}#lineage`
        : `${prefix}/knowledge-bases/${encodeURIComponent(id)}?tab=${section === "vector-indexes" ? "vector-index" : section === "documents" ? "overview" : "embeddings"}`;
  if (resources.isPending)
    return <LoadingState label={`Loading ${label.toLowerCase()} options`} />;
  if (resources.isError)
    return (
      <ErrorState
        error={resources.error}
        onRetry={() => void resources.refetch()}
      />
    );
  return (
    <Section
      title="Explore workspace records"
      description="Select a resource to load its current records from Core."
    >
      <div className="core-resource-controls">
        <label className="form-field">
          <span>{label}</span>
          <select
            value={id}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose a {label.toLowerCase()}</option>
            {resources.data.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {resources.data.pages > 1 && (
          <div className="core-resource-pager">
            <button
              className="button button-secondary"
              type="button"
              disabled={page === 1}
              onClick={() => {
                setSelected("");
                setPage(page - 1);
              }}
            >
              Previous
            </button>
            <span>
              Page {page} of {resources.data.pages}
            </span>
            <button
              className="button button-secondary"
              type="button"
              disabled={page >= resources.data.pages}
              onClick={() => {
                setSelected("");
                setPage(page + 1);
              }}
            >
              Next
            </button>
          </div>
        )}
        {detail && (
          <Link className="button button-secondary" href={detail}>
            Open {label.toLowerCase()} <ArrowUpRight size={15} aria-hidden />
          </Link>
        )}
      </div>
      {!resources.data.items.length ? (
        <EmptyState
          title={`No ${mode.replace("-", " ")} available`}
          description="Create or request access to a resource first."
        />
      ) : !id ? (
        <EmptyState
          title={`Choose a ${label.toLowerCase()}`}
          description="Records will load once you make a selection."
        />
      ) : result.isPending ? (
        <LoadingState label="Loading selected records" />
      ) : result.isError ? (
        <ErrorState
          error={result.error}
          onRetry={() => void result.refetch()}
        />
      ) : (
        <>
          <button
            className="button button-secondary core-resource-refresh"
            type="button"
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
          >
            <RefreshCw size={15} aria-hidden /> Refresh records
          </button>
          <Records view={result.data} title={resourceSections[section].title} />
        </>
      )}
    </Section>
  );
}

function InventoryRecords({
  section,
  workspaceId,
  prefix,
}: {
  section: Inventory;
  workspaceId: string;
  prefix: string;
}) {
  const query = useQuery({
    queryKey: ["workspace", workspaceId, "sidebar-inventory", section],
    queryFn: ({ signal }) => loadInventory(section, workspaceId, signal),
  });
  return (
    <Section
      title="Workspace inventory"
      description="Read-only view of records returned by Core."
      action={
        <button
          className="button button-secondary"
          type="button"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={15} aria-hidden /> Refresh
        </button>
      }
    >
      {section === "members" && (
        <Link className="core-resource-link" href={`${prefix}/settings`}>
          Open workspace settings <ArrowUpRight size={15} aria-hidden />
        </Link>
      )}
      {query.isPending ? (
        <LoadingState label="Loading workspace inventory" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <Records view={query.data} title={resourceSections[section].title} />
      )}
    </Section>
  );
}

export function ResourcePage({
  workspaceSlug,
  section,
}: {
  workspaceSlug: string;
  section: ResourceSection;
}) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const config = resourceSections[section];
  const prefix = `/w/${encodeURIComponent(workspaceSlug)}`;
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Loading workspace access" />
      </Page>
    );
  if (workspaceQuery.isError)
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error}
          onRetry={() => void workspaceQuery.refetch()}
        />
      </Page>
    );
  if (accessQuery.isError)
    return (
      <Page>
        <ErrorState
          error={accessQuery.error}
          onRetry={() => void accessQuery.refetch()}
        />
      </Page>
    );
  if (!workspace || !permissions.has(config.permission))
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  return (
    <Page className="core-resource-page">
      <div className="core-resource-intro">
        <span className="core-resource-kicker">
          {workspace.name} <span aria-hidden> / </span> Workspace records
        </span>
        <PageHeader title={config.title} description={config.description} />
      </div>
      {isInventory(section) ? (
        <InventoryRecords
          key={workspace.id}
          section={section}
          workspaceId={workspace.id}
          prefix={prefix}
        />
      ) : (
        <ScopedRecords
          key={workspace.id}
          section={section}
          workspaceId={workspace.id}
          prefix={prefix}
        />
      )}
    </Page>
  );
}
