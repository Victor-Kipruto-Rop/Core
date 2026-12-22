"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type MonitoringAlert,
  type MonitoringLog,
  type MonitoringPeriod,
  type MonitoringSummary,
  type PlatformMonitoringAlertData,
  type PlatformMonitoringInfrastructure,
  type PlatformMonitoringServices,
  type PlatformMonitoringSilence,
  type PlatformMonitoringSlo,
} from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatDate, formatRelativeDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./monitoring.css";

type MonitoringApiResponse<T> = {
  data: T;
};
type MonitoringApiQuery<T> = UseQueryResult<MonitoringApiResponse<T>, Error>;

const sections = [
  ["monitoring", "Overview"],
  ["monitoring/services", "Services"],
  ["monitoring/pipelines", "Pipeline health"],
  ["monitoring/data-operations", "Data operations"],
  ["monitoring/infrastructure", "Infrastructure"],
  ["monitoring/alerts", "Alerts"],
  ["monitoring/logs", "Logs"],
  ["monitoring/traces", "Traces"],
] as const;

const sectionTitles: Record<string, string> = {
  monitoring: "Monitoring",
  services: "Services",
  pipelines: "Pipeline health",
  "data-operations": "Data operations",
  infrastructure: "Infrastructure",
  alerts: "Alerts",
  logs: "Logs",
  traces: "Traces",
};

function PeriodSelect({
  value,
  onChange,
}: {
  value: MonitoringPeriod;
  onChange: (value: MonitoringPeriod) => void;
}) {
  return (
    <label className="monitoring-period">
      <span>Time window</span>
      <select
        onChange={(event) => onChange(event.target.value as MonitoringPeriod)}
        value={value}
      >
        <option value="1h">Last hour</option>
        <option value="6h">Last 6 hours</option>
        <option value="24h">Last 24 hours</option>
        <option value="7d">Last 7 days</option>
      </select>
    </label>
  );
}

function MonitoringNav({ workspaceSlug }: { workspaceSlug: string }) {
  return (
    <nav aria-label="Monitoring pages" className="monitoring-nav">
      {sections.map(([path, label]) => (
        <Link
          href={`/w/${encodeURIComponent(workspaceSlug)}/${path}`}
          key={path}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

function MetricLine({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="monitoring-metric-line">
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

function SectionLoading({ label }: { label: string }) {
  return <LoadingState label={`Loading ${label}`} />;
}

function SummaryView({
  summary,
  workspaceSlug,
}: {
  summary: MonitoringSummary;
  workspaceSlug: string;
}) {
  const successRate = summary.pipeline.success_rate;
  const terminalRuns =
    summary.pipeline.terminal_run_count ??
    ["succeeded", "failed", "cancelled"].reduce(
      (total, status) => total + (summary.pipeline.by_status[status] ?? 0),
      0,
    );
  const measured = summary.pipeline.runs_with_metrics;
  const runCount = summary.pipeline.run_count;
  return (
    <>
      <section aria-label="Pipeline reliability" className="monitoring-hero">
        <div className="monitoring-hero-copy">
          <div className="monitoring-hero-mark" aria-hidden="true">
            <Activity size={18} />
          </div>
          <div>
            <p className="monitoring-kicker">Pipeline success</p>
            <h2>
              {successRate == null
                ? "No terminal runs"
                : `${(successRate * 100).toFixed(1)}%`}
            </h2>
            <p>
              {successRate == null
                ? "Success rate is unavailable until a run succeeds, fails or is cancelled."
                : `${terminalRuns.toLocaleString()} terminal runs (succeeded, failed or cancelled). ${(runCount - terminalRuns).toLocaleString()} other runs are excluded.`}
            </p>
          </div>
        </div>
        <div className="monitoring-hero-measure">
          <span>Records processed</span>
          <strong>
            {!measured
              ? "Not measured"
              : summary.pipeline.records_processed.toLocaleString()}
          </strong>
          <span>
            {measured === undefined
              ? "Metric coverage was not reported."
              : measured === 0
                ? "No run metrics recorded in this window."
                : `${measured.toLocaleString()} of ${runCount.toLocaleString()} runs reported metrics`}
          </span>
        </div>
      </section>
      <div className="monitoring-overview-grid">
        <Section
          title="Execution ledger"
          description="Completed and active work recorded for this workspace."
          action={
            <Link
              className="text-button"
              href={`/w/${encodeURIComponent(workspaceSlug)}/monitoring/pipelines`}
            >
              View pipeline runs
            </Link>
          }
        >
          <div className="monitoring-ledger">
            <MetricLine
              label="Pipeline runs"
              value={summary.pipeline.run_count.toLocaleString()}
              detail={`${summary.pipeline.by_status.failed ?? 0} failed`}
            />
            <MetricLine
              label="Ingestion runs"
              value={summary.ingestion.run_count.toLocaleString()}
              detail={`${summary.ingestion.records_extracted.toLocaleString()} records extracted`}
            />
            <MetricLine
              label="Processing runs"
              value={summary.processing.run_count.toLocaleString()}
              detail={`${summary.processing.quarantined_records.toLocaleString()} quarantined records`}
            />
          </div>
        </Section>
        <Section
          title="Data footprint"
          description="Catalog and storage totals are current snapshots; schema changes use the selected window."
        >
          <div className="monitoring-ledger">
            <MetricLine
              label="Datasets"
              value={summary.catalog.datasets.toLocaleString()}
            />
            <MetricLine
              label="Classified fields"
              value={summary.catalog.classified_fields.toLocaleString()}
            />
            <MetricLine
              label="Catalogued storage"
              value={`${summary.storage.catalogued_objects.toLocaleString()} objects`}
              detail={`${formatBytes(summary.storage.catalogued_bytes)} recorded`}
            />
            <MetricLine
              label="Schema changes"
              value={summary.catalog.schema_changes.toLocaleString()}
            />
          </div>
        </Section>
      </div>
      <p className="monitoring-footnote">
        {summary.window_start
          ? `Run window: ${formatDate(summary.window_start)} to ${formatDate(summary.observed_at)} (run creation time).`
          : `Database snapshot: ${formatDate(summary.observed_at)}.`}{" "}
        Infrastructure telemetry is shown separately.
      </p>
    </>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let unitIndex = -1;
  do {
    value /= 1024;
    unitIndex += 1;
  } while (value >= 1024 && unitIndex < units.length - 1);
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function QueryError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return <ErrorState error={error} onRetry={onRetry} />;
}

export function MonitoringPage({
  workspaceSlug,
  section,
}: {
  workspaceSlug: string;
  section:
    | "monitoring"
    | "services"
    | "pipelines"
    | "data-operations"
    | "infrastructure"
    | "alerts"
    | "logs"
    | "traces";
}) {
  const { workspace, permissions, workspaceQuery, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<MonitoringPeriod>("24h");
  const [severity, setSeverity] = useState("");
  const [correlationInput, setCorrelationInput] = useState("");
  const [correlationFilter, setCorrelationFilter] = useState("");
  const [silenceDuration, setSilenceDuration] = useState(60);
  const workspaceId = workspace?.id ?? "";
  const canRead = permissions.has("monitoring.read");
  const summaryQuery = useQuery({
    queryKey: queryKeys.monitoring(workspaceId, "summary", period),
    queryFn: ({ signal }) => api.monitoringSummary(workspaceId, period, signal),
    enabled: Boolean(
      workspace &&
      canRead &&
      (section === "monitoring" || section === "data-operations"),
    ),
  });
  const servicesQuery = useQuery({
    queryKey: queryKeys.monitoring(workspaceId, "services"),
    queryFn: ({ signal }) => api.monitoringServices(workspaceId, signal),
    enabled: Boolean(workspace && canRead && section === "services"),
  });
  const pipelineQuery = useQuery({
    queryKey: queryKeys.monitoring(workspaceId, "pipelines", period),
    queryFn: ({ signal }) =>
      api.monitoringPipelines(workspaceId, period, signal),
    enabled: Boolean(workspace && canRead && section === "pipelines"),
  });
  const alertsQuery = useQuery({
    queryKey: queryKeys.monitoring(workspaceId, "alerts"),
    queryFn: ({ signal }) => api.monitoringAlerts(workspaceId, signal),
    enabled: Boolean(workspace && canRead && section === "alerts"),
  });
  const logsQuery = useQuery({
    queryKey: queryKeys.monitoring(
      workspaceId,
      "logs",
      `${period}:${severity}:${correlationFilter}`,
    ),
    queryFn: ({ signal }) =>
      api.monitoringLogs(workspaceId, {
        period,
        severity: severity || undefined,
        correlationId: correlationFilter || undefined,
        signal,
      }),
    enabled: Boolean(workspace && canRead && section === "logs"),
  });
  const tracesQuery = useQuery({
    queryKey: queryKeys.monitoring(workspaceId, "traces", period),
    queryFn: ({ signal }) => api.monitoringTraces(workspaceId, period, signal),
    enabled: Boolean(workspace && canRead && section === "traces"),
  });
  const platformServicesQuery = useQuery({
    queryKey: queryKeys.platformMonitoring("services"),
    queryFn: ({ signal }) => api.platformMonitoringServices(signal),
    enabled: section === "infrastructure",
  });
  const infrastructureQuery = useQuery({
    queryKey: queryKeys.platformMonitoring("infrastructure"),
    queryFn: ({ signal }) => api.platformMonitoringInfrastructure(signal),
    enabled: section === "infrastructure",
  });
  const sloQuery = useQuery({
    queryKey: queryKeys.platformMonitoring("slo", period),
    queryFn: ({ signal }) => api.platformMonitoringSlo(period, signal),
    enabled: section === "infrastructure",
  });
  const platformAlertsQuery = useQuery({
    queryKey: queryKeys.platformMonitoring("alerts"),
    queryFn: ({ signal }) => api.platformMonitoringAlerts(signal),
    enabled: section === "infrastructure",
  });
  const platformSilencesQuery = useQuery({
    queryKey: queryKeys.platformMonitoring("silences"),
    queryFn: ({ signal }) => api.platformMonitoringSilences(signal),
    enabled: section === "infrastructure",
  });
  const invalidatePlatformAlerts = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.platformMonitoring("alerts"),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.platformMonitoring("silences"),
      }),
    ]);
  };
  const platformAcknowledgeMutation = useMutation({
    mutationFn: (fingerprint: string) =>
      api.acknowledgePlatformMonitoringAlert(fingerprint),
    onSuccess: invalidatePlatformAlerts,
  });
  const platformSilenceMutation = useMutation({
    mutationFn: (fingerprint: string) =>
      api.silencePlatformMonitoringAlert(fingerprint, {
        duration_minutes: silenceDuration,
      }),
    onSuccess: invalidatePlatformAlerts,
  });
  const platformUnsilenceMutation = useMutation({
    mutationFn: (silenceId: string) =>
      api.removePlatformMonitoringSilence(silenceId),
    onSuccess: invalidatePlatformAlerts,
  });
  const acknowledgeMutation = useMutation({
    mutationFn: (alert: MonitoringAlert) => {
      if (!workspace) throw new Error("Workspace not found");
      const [alertType, resourceId] = alert.fingerprint.split(":");
      if (
        !resourceId ||
        !(
          alertType === "pipeline_run" ||
          alertType === "ingestion_run" ||
          alertType === "processing_run"
        )
      ) {
        throw new Error(
          "This alert cannot be acknowledged from the workspace.",
        );
      }
      return api.acknowledgeMonitoringAlert(
        workspace.id,
        alertType,
        resourceId,
      );
    },
    onSuccess: async () => {
      if (workspace) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.monitoring(workspace.id, "alerts"),
        });
      }
    },
  });

  const title = sectionTitles[section];
  const periodControl =
    section === "monitoring" ||
    section === "data-operations" ||
    section === "pipelines" ||
    section === "logs" ||
    section === "traces" ||
    section === "infrastructure";
  const refresh = () => {
    if (section === "monitoring" || section === "data-operations")
      void summaryQuery.refetch();
    if (section === "services") void servicesQuery.refetch();
    if (section === "pipelines") void pipelineQuery.refetch();
    if (section === "alerts") void alertsQuery.refetch();
    if (section === "logs") void logsQuery.refetch();
    if (section === "traces") void tracesQuery.refetch();
    if (section === "infrastructure") {
      void platformServicesQuery.refetch();
      void infrastructureQuery.refetch();
      void sloQuery.refetch();
      void platformAlertsQuery.refetch();
      void platformSilencesQuery.refetch();
    }
  };

  if (
    section !== "infrastructure" &&
    (workspaceQuery?.isError || accessQuery?.isError)
  ) {
    return (
      <Page>
        <QueryError
          error={workspaceQuery?.error ?? accessQuery?.error}
          onRetry={() => {
            if (workspaceQuery?.isError) void workspaceQuery.refetch();
            if (accessQuery?.isError) void accessQuery.refetch();
          }}
        />
      </Page>
    );
  }
  if (
    section !== "infrastructure" &&
    (workspaceQuery?.isPending || (workspace && accessQuery?.isPending))
  ) {
    return (
      <Page>
        <SectionLoading label="workspace access" />
      </Page>
    );
  }
  if ((!workspace || !canRead) && section !== "infrastructure") {
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  }

  return (
    <Page className="monitoring-page">
      <PageHeader
        title={title}
        description={
          section === "infrastructure"
            ? "Platform-wide service health, resource measurements, alerts, and service objectives."
            : "Operational signals from this workspace, based on workspace-scoped records and telemetry."
        }
        actions={
          <>
            {periodControl && (
              <PeriodSelect onChange={setPeriod} value={period} />
            )}
            <button
              aria-label={`Refresh ${title.toLowerCase()}`}
              className="button button-secondary"
              onClick={refresh}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} />
              Refresh
            </button>
          </>
        }
      />
      {workspaceSlug && <MonitoringNav workspaceSlug={workspaceSlug} />}
      {section === "monitoring" && (
        <>
          {summaryQuery.isPending ? (
            <SectionLoading label="workspace monitoring" />
          ) : summaryQuery.isError ? (
            <QueryError
              error={summaryQuery.error}
              onRetry={() => void summaryQuery.refetch()}
            />
          ) : (
            <SummaryView
              summary={summaryQuery.data.data}
              workspaceSlug={workspaceSlug}
            />
          )}
        </>
      )}
      {section === "services" && (
        <>
          {servicesQuery.isPending ? (
            <SectionLoading label="workspace services" />
          ) : servicesQuery.isError ? (
            <QueryError
              error={servicesQuery.error}
              onRetry={() => void servicesQuery.refetch()}
            />
          ) : (
            <Section title="Connected services">
              <p className="monitoring-section-note">
                A connection is marked unknown when it has not been checked in
                the last hour. Lifecycle state is shown separately from observed
                health.
              </p>
              {servicesQuery.data.data.services.length === 0 ? (
                <EmptyState
                  title="No services configured"
                  description="Connect a data source or storage service to see its recent checks here."
                />
              ) : (
                <div className="monitoring-table-wrap">
                  <table className="monitoring-table">
                    <thead>
                      <tr>
                        <th scope="col">Service</th>
                        <th scope="col">Kind</th>
                        <th scope="col">Observed health</th>
                        <th scope="col">Lifecycle</th>
                        <th scope="col">Last checked</th>
                        <th scope="col">Last successful sync</th>
                      </tr>
                    </thead>
                    <tbody>
                      {servicesQuery.data.data.services.map((service) => (
                        <tr key={`${service.kind}-${service.id}`}>
                          <th scope="row">{service.name}</th>
                          <td>{service.kind.replaceAll("_", " ")}</td>
                          <td>
                            <StatusBadge status={service.health} />
                          </td>
                          <td>
                            <StatusBadge status={service.lifecycle_status} />
                          </td>
                          <td>
                            {service.last_checked_at
                              ? formatRelativeDate(service.last_checked_at)
                              : "Not checked"}
                          </td>
                          <td>
                            {service.last_success_at
                              ? formatRelativeDate(service.last_success_at)
                              : "No successful sync recorded"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          )}
        </>
      )}
      {section === "pipelines" && (
        <>
          {pipelineQuery.isPending ? (
            <SectionLoading label="pipeline runs" />
          ) : pipelineQuery.isError ? (
            <QueryError
              error={pipelineQuery.error}
              onRetry={() => void pipelineQuery.refetch()}
            />
          ) : pipelineQuery.data.data.length === 0 ? (
            <EmptyState
              title="No pipeline runs in this window"
              description="Pipeline execution records will appear here when a run starts."
            />
          ) : (
            <Section
              title="Recent runs"
              description={`Latest ${pipelineQuery.data.data.length} runs in the ${period} window.`}
            >
              <div className="monitoring-table-wrap">
                <table className="monitoring-table">
                  <thead>
                    <tr>
                      <th scope="col">Pipeline</th>
                      <th scope="col">Status</th>
                      <th scope="col">Trigger</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Records</th>
                      <th scope="col">Started</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pipelineQuery.data.data.map((run) => (
                      <tr key={run.id}>
                        <th scope="row">{run.pipeline_name}</th>
                        <td>
                          <StatusBadge status={run.status} />
                        </td>
                        <td>{run.trigger_type}</td>
                        <td>
                          {run.duration_ms == null
                            ? "—"
                            : `${(run.duration_ms / 1000).toFixed(2)} s`}
                        </td>
                        <td>{run.records_processed.toLocaleString()}</td>
                        <td>
                          {run.started_at
                            ? formatRelativeDate(run.started_at)
                            : formatRelativeDate(run.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </>
      )}
      {section === "data-operations" && (
        <>
          {summaryQuery.isPending ? (
            <SectionLoading label="data operations" />
          ) : summaryQuery.isError ? (
            <QueryError
              error={summaryQuery.error}
              onRetry={() => void summaryQuery.refetch()}
            />
          ) : (
            <DataOperationsView summary={summaryQuery.data.data} />
          )}
        </>
      )}
      {section === "alerts" && (
        <>
          {alertsQuery.isPending ? (
            <SectionLoading label="workspace alerts" />
          ) : alertsQuery.isError ? (
            <QueryError
              error={alertsQuery.error}
              onRetry={() => void alertsQuery.refetch()}
            />
          ) : alertsQuery.data.data.length === 0 ? (
            <EmptyState
              title="No failed operations"
              description="Failed pipeline, ingestion, and processing runs from the last 30 days appear here."
            />
          ) : (
            <Section
              title="Failed workspace operations"
              description="Alerts are derived from persisted run records; acknowledgment is recorded in the workspace audit log."
            >
              {acknowledgeMutation.isError && (
                <ErrorState error={acknowledgeMutation.error} />
              )}
              <div className="monitoring-table-wrap">
                <table className="monitoring-table">
                  <thead>
                    <tr>
                      <th scope="col">Alert</th>
                      <th scope="col">Resource</th>
                      <th scope="col">Status</th>
                      <th scope="col">Created</th>
                      <th scope="col">Acknowledgment</th>
                      {permissions.has("monitoring.alerts.manage") && (
                        <th scope="col">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {alertsQuery.data.data.map((alert) => (
                      <WorkspaceAlertRow
                        alert={alert}
                        canAcknowledge={permissions.has(
                          "monitoring.alerts.manage",
                        )}
                        isPending={acknowledgeMutation.isPending}
                        key={alert.fingerprint}
                        onAcknowledge={() => acknowledgeMutation.mutate(alert)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </>
      )}
      {section === "logs" && (
        <LogsView
          correlationInput={correlationInput}
          logsQuery={logsQuery}
          onApplyCorrelation={() =>
            setCorrelationFilter(correlationInput.trim())
          }
          onChangeCorrelation={setCorrelationInput}
          onChangeSeverity={setSeverity}
          onClear={() => {
            setCorrelationInput("");
            setCorrelationFilter("");
          }}
          severity={severity}
        />
      )}
      {section === "traces" && (
        <>
          {tracesQuery.isPending ? (
            <SectionLoading label="workspace traces" />
          ) : tracesQuery.isError ? (
            <QueryError
              error={tracesQuery.error}
              onRetry={() => void tracesQuery.refetch()}
            />
          ) : tracesQuery.data.data.length === 0 ? (
            <EmptyState
              title="No traces found"
              description="Traces tagged to this workspace will appear after telemetry has been collected."
            />
          ) : (
            <Section title="Workspace traces">
              <div className="monitoring-table-wrap">
                <table className="monitoring-table">
                  <thead>
                    <tr>
                      <th scope="col">Trace</th>
                      <th scope="col">Root operation</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Started</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tracesQuery.data.data.map((trace, index) => {
                      const traceId =
                        typeof trace.traceID === "string"
                          ? trace.traceID
                          : `Trace ${index + 1}`;
                      return (
                        <tr key={traceId}>
                          <th className="monitoring-mono" scope="row">
                            {traceId}
                          </th>
                          <td>
                            {typeof trace.rootTraceName === "string"
                              ? trace.rootTraceName
                              : "Unknown operation"}
                          </td>
                          <td>
                            {typeof trace.durationMs === "number"
                              ? `${trace.durationMs.toFixed(2)} ms`
                              : "Not available"}
                          </td>
                          <td>
                            {typeof trace.startTimeUnixNano === "string"
                              ? formatDate(
                                  new Date(
                                    Number(trace.startTimeUnixNano) / 1_000_000,
                                  ).toISOString(),
                                )
                              : "Not available"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </>
      )}
      {section === "infrastructure" && (
        <InfrastructureView
          infrastructureQuery={infrastructureQuery}
          period={period}
          servicesQuery={platformServicesQuery}
          alertsQuery={platformAlertsQuery}
          silencesQuery={platformSilencesQuery}
          sloQuery={sloQuery}
          silenceDuration={silenceDuration}
          onAcknowledgeAlert={(fingerprint) =>
            platformAcknowledgeMutation.mutate(fingerprint)
          }
          onSilenceAlert={(fingerprint) =>
            platformSilenceMutation.mutate(fingerprint)
          }
          onUnsilence={(silenceId) =>
            platformUnsilenceMutation.mutate(silenceId)
          }
          actionError={
            platformAcknowledgeMutation.error ??
            platformSilenceMutation.error ??
            platformUnsilenceMutation.error
          }
          actionPending={
            platformAcknowledgeMutation.isPending ||
            platformSilenceMutation.isPending ||
            platformUnsilenceMutation.isPending
          }
          onChangeSilenceDuration={setSilenceDuration}
          workspaceSlug={workspaceSlug}
        />
      )}
    </Page>
  );
}

function DataOperationsView({
  summary,
}: {
  summary: import("@/lib/api/client").MonitoringSummary;
}) {
  return (
    <div className="monitoring-overview-grid">
      <Section title="Ingestion">
        <div className="monitoring-ledger">
          <MetricLine
            label="Runs"
            value={summary.ingestion.run_count.toLocaleString()}
          />
          <MetricLine
            label="Records extracted"
            value={summary.ingestion.records_extracted.toLocaleString()}
          />
          <MetricLine
            label="Batches written"
            value={summary.ingestion.batches_written.toLocaleString()}
          />
          {Object.entries(summary.ingestion.by_status).map(
            ([status, count]) => (
              <MetricLine
                key={status}
                label={status}
                value={count.toLocaleString()}
              />
            ),
          )}
        </div>
      </Section>
      <Section title="Processing">
        <div className="monitoring-ledger">
          <MetricLine
            label="Runs"
            value={summary.processing.run_count.toLocaleString()}
          />
          <MetricLine
            label="Input records"
            value={summary.processing.input_records.toLocaleString()}
          />
          <MetricLine
            label="Valid records"
            value={summary.processing.valid_records.toLocaleString()}
          />
          <MetricLine
            label="Quarantined"
            value={summary.processing.quarantined_records.toLocaleString()}
          />
          {Object.entries(summary.processing.by_status).map(
            ([status, count]) => (
              <MetricLine
                key={status}
                label={status}
                value={count.toLocaleString()}
              />
            ),
          )}
        </div>
      </Section>
      <Section title="Storage and catalog">
        <div className="monitoring-ledger">
          <MetricLine
            label="Catalogued objects"
            value={summary.storage.catalogued_objects.toLocaleString()}
          />
          <MetricLine
            label="Recorded bytes"
            value={formatBytes(summary.storage.catalogued_bytes)}
          />
          <MetricLine
            label="Datasets"
            value={summary.catalog.datasets.toLocaleString()}
          />
          <MetricLine
            label="Classified fields"
            value={summary.catalog.classified_fields.toLocaleString()}
          />
          <MetricLine
            label="Schema changes"
            value={summary.catalog.schema_changes.toLocaleString()}
          />
        </div>
      </Section>
    </div>
  );
}

function WorkspaceAlertRow({
  alert,
  canAcknowledge,
  isPending,
  onAcknowledge,
}: {
  alert: MonitoringAlert;
  canAcknowledge: boolean;
  isPending: boolean;
  onAcknowledge: () => void;
}) {
  return (
    <tr>
      <th scope="row">
        <strong>{alert.alert_name}</strong>
        <small className="monitoring-row-subtitle">{alert.summary}</small>
      </th>
      <td className="monitoring-mono">{alert.resource_id.slice(0, 12)}</td>
      <td>
        <StatusBadge status={alert.status} />
      </td>
      <td>{formatRelativeDate(alert.created_at)}</td>
      <td>
        {alert.acknowledged
          ? `Acknowledged ${alert.acknowledged_at ? formatRelativeDate(alert.acknowledged_at) : ""}`
          : "Unacknowledged"}
        {alert.acknowledgement_note && (
          <small className="monitoring-row-subtitle">
            {alert.acknowledgement_note}
          </small>
        )}
      </td>
      {canAcknowledge && (
        <td>
          <button
            className="button button-secondary"
            disabled={alert.acknowledged || isPending}
            onClick={onAcknowledge}
            type="button"
          >
            {alert.acknowledged ? "Acknowledged" : "Acknowledge"}
          </button>
        </td>
      )}
    </tr>
  );
}

function LogsView({
  correlationInput,
  logsQuery,
  onApplyCorrelation,
  onChangeCorrelation,
  onChangeSeverity,
  onClear,
  severity,
}: {
  correlationInput: string;
  logsQuery: MonitoringApiQuery<MonitoringLog[]>;
  onApplyCorrelation: () => void;
  onChangeCorrelation: (value: string) => void;
  onChangeSeverity: (value: string) => void;
  onClear: () => void;
  severity: string;
}) {
  return (
    <>
      <form
        className="monitoring-log-filters"
        onSubmit={(event) => {
          event.preventDefault();
          onApplyCorrelation();
        }}
      >
        <label>
          Severity
          <select
            onChange={(event) => onChangeSeverity(event.target.value)}
            value={severity}
          >
            <option value="">All levels</option>
            {["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"].map(
              (level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          Correlation ID
          <input
            autoComplete="off"
            maxLength={128}
            onChange={(event) => onChangeCorrelation(event.target.value)}
            placeholder="Filter by request"
            value={correlationInput}
          />
        </label>
        <button className="button button-primary" type="submit">
          Apply filter
        </button>
        <button
          className="button button-secondary"
          onClick={onClear}
          type="button"
        >
          Clear
        </button>
      </form>
      {logsQuery.isPending ? (
        <SectionLoading label="workspace logs" />
      ) : logsQuery.isError ? (
        <QueryError
          error={logsQuery.error}
          onRetry={() => void logsQuery.refetch()}
        />
      ) : logsQuery.data.data.length === 0 ? (
        <EmptyState
          title="No matching log entries"
          description="The log service is reachable, but returned no entries for this workspace and filter."
        />
      ) : (
        <Section title="Log entries">
          <div className="monitoring-log-stream">
            {logsQuery.data.data.map((entry, index) => (
              <article
                className="monitoring-log-entry"
                key={`${entry.timestamp}-${index}`}
              >
                <time
                  dateTime={new Date(
                    Number(entry.timestamp) / 1e6,
                  ).toISOString()}
                >
                  {formatDate(
                    new Date(Number(entry.timestamp) / 1e6).toISOString(),
                  )}
                </time>
                <pre>{entry.line}</pre>
              </article>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function InfrastructureView({
  actionError,
  actionPending,
  alertsQuery,
  infrastructureQuery,
  onAcknowledgeAlert,
  onChangeSilenceDuration,
  onSilenceAlert,
  onUnsilence,
  period,
  servicesQuery,
  silenceDuration,
  silencesQuery,
  sloQuery,
  workspaceSlug,
}: {
  actionError: unknown;
  actionPending: boolean;
  alertsQuery: MonitoringApiQuery<PlatformMonitoringAlertData>;
  infrastructureQuery: MonitoringApiQuery<PlatformMonitoringInfrastructure>;
  onAcknowledgeAlert: (fingerprint: string) => void;
  onChangeSilenceDuration: (minutes: number) => void;
  onSilenceAlert: (fingerprint: string) => void;
  onUnsilence: (silenceId: string) => void;
  period: MonitoringPeriod;
  servicesQuery: MonitoringApiQuery<PlatformMonitoringServices>;
  silenceDuration: number;
  silencesQuery: MonitoringApiQuery<PlatformMonitoringSilence[]>;
  sloQuery: MonitoringApiQuery<PlatformMonitoringSlo>;
  workspaceSlug: string;
}) {
  const queries = [
    servicesQuery,
    infrastructureQuery,
    sloQuery,
    alertsQuery,
    silencesQuery,
  ];
  const denied = queries.some(
    (query) =>
      query.isError &&
      query.error instanceof ApiError &&
      query.error.status === 403,
  );
  if (denied)
    return (
      <AccessDenied
        href={
          workspaceSlug
            ? `/w/${encodeURIComponent(workspaceSlug)}/overview`
            : "/"
        }
      />
    );
  if (
    servicesQuery.isPending ||
    infrastructureQuery.isPending ||
    sloQuery.isPending ||
    alertsQuery.isPending ||
    silencesQuery.isPending
  )
    return <SectionLoading label="platform infrastructure" />;
  if (servicesQuery.isError)
    return (
      <QueryError
        error={servicesQuery.error}
        onRetry={() => void servicesQuery.refetch()}
      />
    );
  if (infrastructureQuery.isError)
    return (
      <QueryError
        error={infrastructureQuery.error}
        onRetry={() => void infrastructureQuery.refetch()}
      />
    );
  if (sloQuery.isError)
    return (
      <QueryError
        error={sloQuery.error}
        onRetry={() => void sloQuery.refetch()}
      />
    );
  if (alertsQuery.isError)
    return (
      <QueryError
        error={alertsQuery.error}
        onRetry={() => void alertsQuery.refetch()}
      />
    );
  if (silencesQuery.isError)
    return (
      <QueryError
        error={silencesQuery.error}
        onRetry={() => void silencesQuery.refetch()}
      />
    );
  const services = servicesQuery.data.data.services;
  const metrics = infrastructureQuery.data.data.metrics;
  const slo = sloQuery.data.data;
  const activeAlerts = alertsQuery.data.data.active;
  const alertHistory = alertsQuery.data.data.history;
  const silences = silencesQuery.data.data;
  return (
    <>
      <p className="monitoring-platform-notice">
        Platform-wide host and service telemetry is visible only to configured
        platform administrators. A missing series is shown as unavailable, not
        as a healthy service.
      </p>
      <Section
        title="Infrastructure measurements"
        description={`Live Prometheus samples · SLO window ${period}`}
      >
        <div className="monitoring-infrastructure-grid">
          {Object.entries(metrics).map(([name, value]) => (
            <MetricLine
              key={name}
              label={name.replaceAll("_", " ")}
              value={formatInfrastructureMetric(name, value)}
            />
          ))}
        </div>
      </Section>
      <div className="monitoring-overview-grid">
        <Section title="Scrape targets">
          {services.length === 0 ? (
            <EmptyState
              title="No scrape targets returned"
              description="Prometheus is reachable but has no service series."
            />
          ) : (
            <div className="monitoring-ledger">
              {services.map((service, index) => (
                <MetricLine
                  key={`${service.name}-${service.instance ?? index}`}
                  label={service.instance ?? service.name}
                  value={service.state}
                  detail={service.name}
                />
              ))}
            </div>
          )}
        </Section>
        <Section
          title="Service objectives"
          description={`Measured over the selected ${period} request window.`}
        >
          <div className="monitoring-ledger">
            <MetricLine
              label="Availability"
              value={
                slo.availability.measured == null
                  ? "Insufficient samples"
                  : `${(slo.availability.measured * 100).toFixed(3)}%`
              }
              detail={`Target ${(slo.availability.target * 100).toFixed(1)}%`}
            />
            <MetricLine
              label="p95 latency"
              value={
                slo.latency_p95.measured_seconds == null
                  ? "Insufficient samples"
                  : `${(slo.latency_p95.measured_seconds * 1000).toFixed(0)} ms`
              }
              detail={`Target ${slo.latency_p95.target_seconds * 1000} ms`}
            />
            <MetricLine
              label="Error budget used"
              value={
                slo.availability.error_budget_consumed_percent == null
                  ? "Not measured"
                  : `${slo.availability.error_budget_consumed_percent.toFixed(2)}%`
              }
              detail={`${slo.request_count?.toLocaleString() ?? "No"} requests in window`}
            />
          </div>
        </Section>
      </div>
      {actionError != null && <ErrorState error={actionError} />}
      <Section
        title="Platform alerts"
        description="Alertmanager incidents are persisted as they are observed. Actions are recorded with the platform administrator account."
        action={
          <label className="monitoring-period">
            <span>Silence duration</span>
            <select
              onChange={(event) =>
                onChangeSilenceDuration(Number(event.target.value))
              }
              value={silenceDuration}
            >
              <option value={15}>15 minutes</option>
              <option value={60}>1 hour</option>
              <option value={240}>4 hours</option>
              <option value={1440}>24 hours</option>
            </select>
          </label>
        }
      >
        {activeAlerts.length === 0 ? (
          <EmptyState
            title="No active platform alerts"
            description="Alertmanager has no firing alerts in the current snapshot."
          />
        ) : (
          <div className="monitoring-table-wrap">
            <table className="monitoring-table">
              <thead>
                <tr>
                  <th scope="col">Alert</th>
                  <th scope="col">Severity</th>
                  <th scope="col">State</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {activeAlerts.map((alert) => (
                  <tr key={alert.fingerprint}>
                    <th scope="row">
                      <strong>{alert.alert_name}</strong>
                      <small className="monitoring-row-subtitle">
                        {alert.summary}
                      </small>
                      <small className="monitoring-row-subtitle monitoring-mono">
                        {alert.fingerprint}
                      </small>
                    </th>
                    <td>
                      <StatusBadge status={alert.severity} />
                    </td>
                    <td>
                      <StatusBadge
                        status={
                          alert.silenced
                            ? "silenced"
                            : alert.acknowledged
                              ? "acknowledged"
                              : "firing"
                        }
                      />
                    </td>
                    <td>
                      <div className="monitoring-action-buttons">
                        <button
                          className="button button-secondary"
                          disabled={alert.acknowledged || actionPending}
                          onClick={() => onAcknowledgeAlert(alert.fingerprint)}
                          type="button"
                        >
                          {alert.acknowledged ? "Acknowledged" : "Acknowledge"}
                        </button>
                        <button
                          className="button button-secondary"
                          disabled={alert.silenced || actionPending}
                          onClick={() => onSilenceAlert(alert.fingerprint)}
                          type="button"
                        >
                          {alert.silenced ? "Silenced" : "Silence"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <div className="monitoring-overview-grid">
        <Section title="Active silences">
          {silences.length === 0 ? (
            <EmptyState
              title="No active silences"
              description="New Alertmanager silences appear here."
            />
          ) : (
            <div className="monitoring-ledger">
              {silences.map((silence, index) => {
                const id = typeof silence.id === "string" ? silence.id : null;
                const endsAt =
                  typeof silence.ends_at === "string"
                    ? silence.ends_at
                    : undefined;
                const comment =
                  typeof silence.comment === "string"
                    ? silence.comment
                    : "No comment";
                return (
                  <div className="monitoring-silence-row" key={id ?? index}>
                    <div>
                      <strong className="monitoring-mono">
                        {id ?? "Silence"}
                      </strong>
                      <p>{comment}</p>
                      <small>
                        {endsAt
                          ? `Ends ${formatRelativeDate(endsAt)}`
                          : "Expiry unavailable"}
                      </small>
                    </div>
                    {id && (
                      <button
                        className="button button-secondary"
                        disabled={actionPending}
                        onClick={() => onUnsilence(id)}
                        type="button"
                      >
                        End silence
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Section>
        <Section title="Incident history">
          {alertHistory.length === 0 ? (
            <EmptyState
              title="No incidents recorded"
              description="Resolved and firing incidents from Alertmanager are stored here."
            />
          ) : (
            <div className="monitoring-ledger">
              {alertHistory.slice(0, 20).map((incident) => (
                <MetricLine
                  key={`${incident.fingerprint}-${incident.started_at}`}
                  label={incident.alert_name}
                  value={incident.status}
                  detail={`${formatRelativeDate(incident.started_at)} · ${incident.summary}`}
                />
              ))}
            </div>
          )}
        </Section>
      </div>
    </>
  );
}

function formatInfrastructureMetric(name: string, value: number | null) {
  if (value == null) return "Unavailable";
  if (name.endsWith("_bytes")) return formatBytes(value);
  if (name.endsWith("_percent")) return `${value.toFixed(1)}%`;
  if (name.endsWith("_up")) return value === 1 ? "Up" : "Down";
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
