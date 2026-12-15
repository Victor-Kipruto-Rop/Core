"use client";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { api } from "@/lib/api/client";
import { formatDate, formatRelativeDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { useWorkspaceScope } from "../workspaces/hooks";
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
}: {
  label: string;
  value: number | null | undefined;
  href: string;
}) {
  return (
    <Link className="metric-card" href={href}>
      <span className="metric-top">{label}</span>
      <strong className="metric-value">
        {value == null ? "Not available" : value.toLocaleString()}
      </strong>
      <span className="metric-footnote">
        {value == null ? "Restricted" : "Current workspace total"}
      </span>
    </Link>
  );
}
function UnavailableMetric({ label }: { label: string }) {
  return (
    <div
      className="metric-card metric-unavailable"
      aria-label={`${label}: not available in this phase`}
    >
      <span className="metric-top">{label}</span>
      <strong className="metric-value">Not available</strong>
      <span className="metric-footnote">Not available in this phase</span>
    </div>
  );
}
export function OverviewPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const workspaceId = workspace?.id ?? workspaceSlug;
  const canViewRuns = permissions.has("pipelines.read");
  const canViewActivity = permissions.has("audit_logs.read");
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
  if (summaryQuery.isPending)
    return (
      <div className="page-content">
        <FoundationReadiness />
        <LoadingState label="Loading workspace overview" />
      </div>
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
      <PageHeader
        title="Overview"
        description={
          workspace?.description ||
          "Workspace resources and activity from the platform API."
        }
        actions={
          <>
            <button
              className="button button-secondary"
              disabled={summaryQuery.isFetching}
              onClick={() => {
                void summaryQuery.refetch();
                if (canViewRuns) void runsQuery.refetch();
                if (canViewActivity) void activityQuery.refetch();
              }}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} /> Refresh
            </button>
            {permissions.has("data_sources.read") && (
              <Link
                className="button button-primary"
                href={`/w/${workspaceSlug}/data-sources`}
              >
                Data sources
              </Link>
            )}
            {canViewRuns && (
              <Link
                className="button button-secondary"
                href={`/w/${workspaceSlug}/pipelines`}
              >
                Pipelines
              </Link>
            )}
          </>
        }
      />
      <FoundationReadiness />
      <div className="metric-grid">
        <Metric
          label="Data sources"
          value={summary.data_sources}
          href={`/w/${workspaceSlug}/data-sources`}
        />
        <Metric
          label="Pipelines"
          value={summary.pipelines}
          href={`/w/${workspaceSlug}/pipelines`}
        />
        <Metric
          label="Pipeline runs"
          value={summary.pipeline_runs}
          href={`/w/${workspaceSlug}/pipeline-runs`}
        />
        <Metric
          label="Datasets"
          value={summary.datasets}
          href={`/w/${workspaceSlug}/datasets`}
        />
        <UnavailableMetric label="Knowledge bases" />
        <UnavailableMetric label="Documents" />
        <UnavailableMetric label="Open alerts" />
        <Metric
          label="Failed runs"
          value={summary.failed_runs}
          href={`/w/${workspaceSlug}/pipeline-runs`}
        />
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
            runs.slice(0, 3).map((run) => (
              <Link
                className="live-list-row"
                href={`/w/${workspaceSlug}/pipeline-runs/${run.id}`}
                key={run.id}
              >
                <span>
                  <strong>{run.pipeline_name}</strong>
                  <small>{formatRelativeDate(run.created_at)}</small>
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
            auditEvents.slice(0, 3).map((event) => (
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
