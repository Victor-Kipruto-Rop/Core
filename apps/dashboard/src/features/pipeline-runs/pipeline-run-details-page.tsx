"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, RotateCcw } from "lucide-react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { formatCount, formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function PipelineRunDetailsPage({
  workspaceSlug,
  runId,
}: {
  workspaceSlug: string;
  runId: string;
}) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const runQuery = useQuery({
    queryKey: queryKeys.pipelineRun(workspace?.id ?? workspaceSlug, runId),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.pipelineRun(workspace.id, runId, signal)).data;
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
    refetchInterval: (query) =>
      ["queued", "starting", "running"].includes(query.state.data?.status ?? "")
        ? 2500
        : false,
  });
  const tasksQuery = useQuery({
    queryKey: queryKeys.pipelineTasks(workspace?.id ?? workspaceSlug, runId),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineRunTasks(workspace.id, runId, signal);
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
    refetchInterval: () =>
      ["queued", "starting", "running"].includes(runQuery.data?.status ?? "")
        ? 2500
        : false,
  });
  const logsQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "pipeline-run-logs",
      runId,
    ],
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineRunLogs(workspace.id, runId, signal);
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const metricsQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "pipeline-run-metrics",
      runId,
    ],
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.pipelineRunMetrics(workspace.id, runId, signal)).data;
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const cancelRun = useMutation({
    mutationFn: async () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.cancelPipelineRun(workspace.id, runId);
    },
    onSuccess: async () => {
      notify.info(
        "Cancellation requested. The active task may finish before it stops.",
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.pipelineRun(workspace?.id ?? "", runId),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.pipelineTasks(workspace?.id ?? "", runId),
      });
    },
    onError: (error) => notify.fromError(error),
  });
  const replayRun = useMutation({
    mutationFn: async () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.replayPipelineRun(workspace.id, runId, crypto.randomUUID());
    },
    onSuccess: async (result) => {
      notify.success("Pipeline replay queued.");
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace?.id ?? "", "pipeline-runs"],
      });
      window.location.assign(
        `/w/${encodeURIComponent(workspaceSlug)}/pipeline-runs/${result.data.id}`,
      );
    },
    onError: (error) => notify.fromError(error),
  });
  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("pipelines.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  if (runQuery.isPending || tasksQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading run details" />
      </Page>
    );
  if (runQuery.isError)
    return (
      <Page>
        <ErrorState
          error={runQuery.error}
          onRetry={() => void runQuery.refetch()}
        />
      </Page>
    );
  if (tasksQuery.isError)
    return (
      <Page>
        <ErrorState
          error={tasksQuery.error}
          onRetry={() => void tasksQuery.refetch()}
        />
      </Page>
    );
  const run = runQuery.data;
  return (
    <Page>
      <PageHeader
        title="Pipeline run"
        description={`Execution of ${run.pipeline_name} · ${formatDate(run.created_at)}`}
        actions={
          permissions.has("pipelines.execute") ? (
            <div className="form-actions">
              {["queued", "starting", "running"].includes(run.status) && (
                <button
                  className="button button-secondary"
                  disabled={cancelRun.isPending}
                  onClick={() => cancelRun.mutate()}
                  type="button"
                >
                  <Ban size={16} />
                  {cancelRun.isPending ? "Requesting…" : "Cancel run"}
                </button>
              )}
              {[
                "succeeded",
                "partially_succeeded",
                "failed",
                "cancelled",
                "timed_out",
              ].includes(run.status) && (
                <button
                  className="button button-secondary"
                  disabled={replayRun.isPending}
                  onClick={() => replayRun.mutate()}
                  type="button"
                >
                  <RotateCcw size={16} />
                  {replayRun.isPending ? "Queueing replay…" : "Replay run"}
                </button>
              )}
            </div>
          ) : undefined
        }
      />
      {cancelRun.isError && (
        <ErrorState
          error={cancelRun.error}
          title="Could not cancel this pipeline run"
          retryLabel="Retry cancellation"
          onRetry={() => cancelRun.mutate()}
        />
      )}
      {replayRun.isError && (
        <ErrorState
          error={replayRun.error}
          title="Could not replay this pipeline run"
          retryLabel="Retry replay"
          onRetry={() => replayRun.mutate()}
        />
      )}
      <div className="detail-grid">
        <div className="detail-card">
          <span>Pipeline</span>
          <strong>{run.pipeline_name}</strong>
        </div>
        <div className="detail-card">
          <span>Status</span>
          <div aria-atomic="true" aria-live="polite" role="status">
            <StatusBadge status={run.status} />
          </div>
        </div>
        <div className="detail-card">
          <span>Trigger</span>
          <strong>{run.trigger_type}</strong>
        </div>
        <div className="detail-card">
          <span>Version</span>
          <strong>{run.pipeline_version_id.slice(0, 8)}</strong>
        </div>
        <div className="detail-card">
          <span>Started</span>
          <strong>{formatDate(run.started_at)}</strong>
        </div>
        <div className="detail-card">
          <span>Completed</span>
          <strong>{formatDate(run.completed_at)}</strong>
        </div>
      </div>
      <Section
        title="Record counters"
        description="These values are reported by the backend run record."
      >
        <div className="detail-grid">
          <div className="detail-card">
            <span>Extracted</span>
            <strong>{formatCount(run.records_extracted)}</strong>
          </div>
          <div className="detail-card">
            <span>Processed</span>
            <strong>{formatCount(run.records_processed)}</strong>
          </div>
          <div className="detail-card">
            <span>Failed</span>
            <strong>{formatCount(run.records_failed)}</strong>
          </div>
        </div>
      </Section>
      {run.error_summary && (
        <Section title="Run error">
          <div className="inline-alert error-alert" role="alert">
            <div>
              <strong>{run.error_code || "Execution error"}</strong>
              <p>{run.error_summary}</p>
            </div>
          </div>
        </Section>
      )}
      {metricsQuery.data && (
        <Section
          title="Execution metrics"
          description="Durations and task counters captured for this run."
        >
          <div className="detail-grid">
            <div className="detail-card">
              <span>Queue time</span>
              <strong>{metricsQuery.data.queued_ms} ms</strong>
            </div>
            <div className="detail-card">
              <span>Execution time</span>
              <strong>{metricsQuery.data.execution_ms} ms</strong>
            </div>
            <div className="detail-card">
              <span>Tasks</span>
              <strong>{formatCount(metricsQuery.data.task_count)}</strong>
            </div>
            <div className="detail-card">
              <span>Retries</span>
              <strong>{formatCount(metricsQuery.data.retry_count)}</strong>
            </div>
          </div>
        </Section>
      )}
      {logsQuery.data && logsQuery.data.length > 0 && (
        <Section
          title="Execution log"
          description="Durable orchestration events for this run."
        >
          <div className="activity-list">
            {logsQuery.data.map((log) => (
              <article className="activity-row" key={log.id}>
                <div className="activity-main">
                  <strong>{log.level.toUpperCase()}</strong>
                  <span>{log.message}</span>
                  <span>{formatDate(log.created_at)}</span>
                </div>
              </article>
            ))}
          </div>
        </Section>
      )}
      <Section
        title="Task history"
        description="Recorded task metadata for this run."
      >
        {tasksQuery.data.length === 0 ? (
          <EmptyState
            title="No tasks recorded"
            description="The run contains no task records."
          />
        ) : (
          <div className="activity-list">
            {tasksQuery.data.map((task) => (
              <article className="activity-row" key={task.id}>
                <div className="activity-main">
                  <strong>
                    {task.task_type} · {task.node_id}
                  </strong>
                  <span>
                    {task.attempts.length} attempt
                    {task.attempts.length === 1 ? "" : "s"} ·{" "}
                    {formatCount(task.records_processed)} processed
                  </span>
                  {task.attempts.map((attempt) => (
                    <span key={attempt.attempt_number}>
                      Attempt {attempt.attempt_number}: {attempt.status}
                      {attempt.duration_ms === null
                        ? ""
                        : ` · ${attempt.duration_ms} ms`}
                      {attempt.error_summary
                        ? ` · ${attempt.error_summary}`
                        : ""}
                    </span>
                  ))}
                </div>
                <StatusBadge status={task.status} />
              </article>
            ))}
          </div>
        )}
      </Section>
    </Page>
  );
}
