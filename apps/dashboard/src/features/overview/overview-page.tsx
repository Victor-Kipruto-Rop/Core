"use client";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Database,
  GitBranch,
  Layers3,
  RefreshCw,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { api } from "@/lib/api/client";
import {
  formatCount,
  formatDate,
  formatDuration,
  formatRelativeDate,
} from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./workspace-overview.css";
import { FoundationReadiness } from "./foundation-readiness";

const LiveOverviewCharts = dynamic(
  () =>
    import("./live-overview-charts").then(
      (module) => module.LiveOverviewCharts,
    ),
  { ssr: false, loading: () => <p role="status">Loading activity charts…</p> },
);
function Metric({
  label,
  value,
  href,
  icon: Icon,
  detail,
  tone,
}: {
  label: string;
  value?: number | null;
  href?: string;
  icon: LucideIcon;
  detail: string;
  tone?: "attention";
}) {
  const content = (
    <>
      <span className="overview-metric-heading">
        <span className="overview-metric-icon">
          <Icon aria-hidden="true" size={16} />
        </span>
        {href && <ArrowUpRight aria-hidden="true" size={13} />}
      </span>
      <span className="overview-metric-label">{label}</span>
      <strong
        className={
          value == null ? "overview-metric-missing" : "overview-metric-value"
        }
      >
        {value == null ? detail : formatCount(value)}
      </strong>
      {value != null && <small>{detail}</small>}
    </>
  );
  const props = { className: "metric-card overview-metric", "data-tone": tone };
  return href ? (
    <Link {...props} href={href}>
      {content}
    </Link>
  ) : (
    <div {...props}>{content}</div>
  );
}

export function OverviewPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const workspaceId = workspace?.id ?? workspaceSlug;
  const canViewRuns = permissions.has("pipelines.read");
  const canViewActivity = permissions.has("audit_logs.read");
  const canViewCatalog = permissions.has("datasets.read");
  const prefix = `/w/${encodeURIComponent(workspaceSlug)}`;
  const summaryQuery = useQuery({
    queryKey: queryKeys.overview(workspaceId),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.workspaceSummary(workspace.id, signal)).data;
    },
    enabled: Boolean(workspace),
  });
  const runsQuery = useQuery({
    queryKey: queryKeys.pipelineRuns(workspaceId, 1),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineRuns(workspace.id, { page: 1, signal });
    },
    enabled: Boolean(workspace && canViewRuns),
  });
  const activityQuery = useQuery({
    queryKey: queryKeys.auditLogs(workspaceId, 1),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.auditLogs(workspace.id, 1, signal);
    },
    enabled: Boolean(workspace && canViewActivity),
  });
  const knowledgeQuery = useQuery({
    queryKey: ["overview-knowledge-inventory", workspaceId],
    queryFn: ({ signal }) => api.knowledgeBases(workspaceId, signal),
    enabled: Boolean(workspace && canViewCatalog),
  });
  if (summaryQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading workspace overview" />
      </Page>
    );
  if (summaryQuery.isError)
    return (
      <Page>
        <FoundationReadiness />
        <ErrorState
          error={summaryQuery.error}
          onRetry={() => void summaryQuery.refetch()}
        />
      </Page>
    );
  const summary = summaryQuery.data;
  const runs = runsQuery.data?.data ?? [];
  const auditEvents = activityQuery.data?.data ?? [];
  const activityMessage = !canViewActivity
    ? "Audit access is restricted."
    : activityQuery.isPending
      ? "Loading workspace activity…"
      : activityQuery.isError
        ? "Workspace activity could not be loaded."
        : undefined;
  const runsMessage = !canViewRuns
    ? "Pipeline run access is restricted."
    : runsQuery.isPending
      ? "Loading pipeline runs…"
      : runsQuery.isError
        ? "Pipeline runs could not be loaded."
        : undefined;
  return (
    <Page className="live-overview">
      <header className="overview-banner">
        <div className="overview-banner-copy">
          <p className="overview-eyebrow">
            <span aria-hidden="true" /> Workspace overview
          </p>
          <h1>Overview</h1>
          <p className="overview-workspace-name">{workspace?.name}</p>
          <p className="overview-intro">
            {workspace?.description ||
              "See what’s connected, what’s running, and what needs a closer look."}
          </p>
          <div className="overview-banner-actions">
            {canViewRuns ? (
              <Link
                className="overview-action overview-action-primary"
                href={`${prefix}/pipelines`}
              >
                Open pipelines <ArrowRight aria-hidden="true" size={16} />
              </Link>
            ) : permissions.has("data_sources.read") ? (
              <Link
                className="overview-action overview-action-primary"
                href={`${prefix}/data-sources`}
              >
                Open data sources <ArrowRight aria-hidden="true" size={16} />
              </Link>
            ) : null}
            <button
              className="overview-action"
              disabled={summaryQuery.isFetching}
              onClick={() => {
                void summaryQuery.refetch();
                if (canViewRuns) void runsQuery.refetch();
                if (canViewActivity) void activityQuery.refetch();
                if (canViewCatalog) void knowledgeQuery.refetch();
              }}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} />{" "}
              {summaryQuery.isFetching ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        <aside className="overview-run-focus" aria-label="Latest pipeline run">
          <span className="overview-run-caption">
            <Activity aria-hidden="true" size={16} /> Latest pipeline run
          </span>
          {runsMessage ? (
            <p>{runsMessage}</p>
          ) : runs.length === 0 ? (
            <>
              <strong>No runs recorded</strong>
              <p>When a pipeline runs, its latest status appears here.</p>
            </>
          ) : (
            <>
              <strong>{runs[0].pipeline_name}</strong>
              <div className="overview-run-detail">
                <StatusBadge status={runs[0].status} />
                <span>{formatRelativeDate(runs[0].created_at)}</span>
              </div>
              <Link
                href={`${prefix}/pipeline-runs/${encodeURIComponent(runs[0].id)}`}
              >
                Inspect run <ArrowUpRight aria-hidden="true" size={14} />
              </Link>
            </>
          )}
        </aside>
      </header>
      <section aria-labelledby="overview-inventory">
        <div className="overview-section-title">
          <div>
            <p className="overview-section-kicker">Inventory</p>
            <h2 id="overview-inventory">Workspace at a glance</h2>
          </div>
          <span className="overview-update">
            Summary fetched{" "}
            <time dateTime={new Date(summaryQuery.dataUpdatedAt).toISOString()}>
              {formatDate(new Date(summaryQuery.dataUpdatedAt).toISOString())}
            </time>
          </span>
        </div>
        <div className="overview-inventory-grid">
          <Metric
            label="Data sources"
            value={summary.data_sources}
            href={
              summary.data_sources == null
                ? undefined
                : `${prefix}/data-sources`
            }
            icon={Database}
            detail={
              summary.data_sources == null ? "Restricted" : "Registered sources"
            }
          />
          <Metric
            label="Pipelines"
            value={summary.pipelines}
            href={summary.pipelines == null ? undefined : `${prefix}/pipelines`}
            icon={Workflow}
            detail={
              summary.pipelines == null ? "Restricted" : "Workspace pipelines"
            }
          />
          <Metric
            label="Datasets"
            value={summary.datasets}
            href={summary.datasets == null ? undefined : `${prefix}/datasets`}
            icon={Layers3}
            detail={
              summary.datasets == null ? "Restricted" : "Cataloged datasets"
            }
          />
          <Metric
            label="Knowledge bases"
            value={knowledgeQuery.data?.total}
            href={canViewCatalog ? `${prefix}/knowledge-bases` : undefined}
            icon={BookOpen}
            detail={
              !canViewCatalog
                ? "Restricted"
                : knowledgeQuery.isError
                  ? "Could not load"
                  : knowledgeQuery.isPending
                    ? "Loading…"
                    : "Active knowledge bases"
            }
          />
          <Metric
            label="Pipeline runs"
            value={summary.pipeline_runs}
            href={
              summary.pipeline_runs == null
                ? undefined
                : `${prefix}/pipeline-runs`
            }
            icon={Activity}
            detail={
              summary.pipeline_runs == null ? "Restricted" : "Recorded runs"
            }
          />
          <Metric
            label="Failed runs"
            value={summary.failed_runs}
            href={
              summary.failed_runs == null
                ? undefined
                : `${prefix}/pipeline-runs`
            }
            icon={GitBranch}
            tone={summary.failed_runs ? "attention" : undefined}
            detail={
              summary.failed_runs == null ? "Restricted" : "Recorded failures"
            }
          />
        </div>
      </section>
      <div className="overview-section-title overview-signal-heading">
        <div>
          <p className="overview-section-kicker">Activity</p>
          <h2>Execution and audit signals</h2>
        </div>
        {canViewRuns && (
          <Link
            href={`${prefix}/pipeline-runs`}
            className="overview-inline-link"
          >
            Run history <ArrowDownRight aria-hidden="true" size={15} />
          </Link>
        )}
      </div>
      <LiveOverviewCharts
        auditEvents={auditEvents}
        runs={runs}
        canViewActivity={
          canViewActivity && !activityQuery.isPending && !activityQuery.isError
        }
        canViewRuns={canViewRuns && !runsQuery.isPending && !runsQuery.isError}
        activityMessage={activityMessage}
        runsMessage={runsMessage}
      />
      <div className="live-overview-lists">
        <section className="live-list-panel" aria-label="Recent pipeline runs">
          <div className="live-list-heading">
            <h2>Recent pipeline runs</h2>
            {canViewRuns && (
              <Link href={`/w/${workspaceSlug}/pipeline-runs`}>View all</Link>
            )}
          </div>
          {!canViewRuns ? (
            <EmptyState
              title="Restricted"
              description="Your role cannot view pipeline runs."
            />
          ) : runsQuery.isPending ? (
            <LoadingState label="Loading pipeline runs" />
          ) : runsQuery.isError ? (
            <ErrorState
              error={runsQuery.error}
              onRetry={() => void runsQuery.refetch()}
            />
          ) : runs.length === 0 ? (
            <EmptyState
              title="No pipeline runs yet"
              description="Runs will appear when the API records them."
            />
          ) : (
            runs.slice(0, 5).map((run) => (
              <Link
                className="live-list-row"
                href={`/w/${workspaceSlug}/pipeline-runs/${run.id}`}
                key={run.id}
              >
                <span>
                  <strong>{run.pipeline_name}</strong>
                  <small>
                    {formatRelativeDate(run.created_at)}
                    {run.duration_ms == null
                      ? ""
                      : ` · ${formatDuration(run.duration_ms)}`}
                  </small>
                </span>
                <StatusBadge status={run.status} />
              </Link>
            ))
          )}
        </section>
        <section className="live-list-panel" aria-label="Workspace audit trail">
          <div className="live-list-heading">
            <h2>Workspace audit trail</h2>
            {canViewActivity && (
              <Link href={`/w/${workspaceSlug}/audit-logs`}>
                Full audit log
              </Link>
            )}
          </div>
          {!canViewActivity ? (
            <EmptyState
              title="Restricted"
              description="Your role cannot view audit logs."
            />
          ) : activityQuery.isPending ? (
            <LoadingState label="Loading activity" />
          ) : activityQuery.isError ? (
            <ErrorState
              error={activityQuery.error}
              onRetry={() => void activityQuery.refetch()}
            />
          ) : auditEvents.length === 0 ? (
            <EmptyState
              title="No activity recorded"
              description="Events will appear when the API records them."
            />
          ) : (
            auditEvents.slice(0, 5).map((event) => (
              <div className="live-list-row" key={event.id}>
                <span>
                  <strong>{event.action.replaceAll(".", " ")}</strong>
                  <small>
                    {event.resource_type} · {event.outcome}
                  </small>
                </span>
                <small>{formatDate(event.created_at)}</small>
              </div>
            ))
          )}
        </section>
      </div>
    </Page>
  );
}
