"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  RefreshCw,
  Workflow,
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
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type PipelineRun } from "@/lib/api/client";
import { formatDate, formatDuration } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./run-history.css";

const statusOptions = [
  ["", "All statuses"],
  ["queued", "Queued"],
  ["running", "Running"],
  ["succeeded", "Succeeded"],
  ["failed", "Failed"],
  ["timed_out", "Timed out"],
  ["cancelled", "Cancelled"],
] as const;

export function PipelineRunsPage({ workspaceSlug }: { workspaceSlug: string }) {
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
        <LoadingState label="Checking access to pipeline runs" />
      </Page>
    );
  }
  if (!workspace || !permissions.has("pipelines.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <RunHistory
      key={workspace.id}
      workspaceId={workspace.id}
      workspaceSlug={workspace.slug}
    />
  );
}

function RunHistory({
  workspaceId,
  workspaceSlug,
}: {
  workspaceId: string;
  workspaceSlug: string;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const base = `/w/${encodeURIComponent(workspaceSlug)}`;
  const query = useQuery({
    queryKey: queryKeys.pipelineRuns(workspaceId, page, status),
    queryFn: ({ signal }) =>
      api.pipelineRuns(workspaceId, { page, status, signal }),
  });
  const response = query.data;
  const visibleTotal = response?.pagination.total_items;
  const activeStatus = statusOptions.find(([value]) => value === status)?.[1];
  const reset = () => {
    setStatus("");
    setPage(1);
  };

  return (
    <Page className="run-history">
      <header className="run-history-hero">
        <div>
          <p className="run-history-kicker">
            <Activity aria-hidden="true" size={16} /> Data engineering
          </p>
          <h1>Pipeline runs</h1>
          <p>
            Follow execution from queue to outcome. Open a run for its task
            results, timings and logs.
          </p>
          <Link className="run-history-jump" href={`${base}/pipelines`}>
            <Workflow aria-hidden="true" size={17} /> View pipelines{" "}
            <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </div>
        <div className="run-history-total">
          <span>{status ? `${activeStatus} runs` : "Recorded runs"}</span>
          <strong>
            {!query.isError && visibleTotal !== undefined
              ? visibleTotal.toLocaleString()
              : "—"}
          </strong>
          <small>
            {query.isError
              ? "Count unavailable"
              : query.isPending
                ? "Loading workspace history"
                : "Count returned by Core for this view"}
          </small>
        </div>
      </header>

      <section
        className="run-history-panel"
        aria-labelledby="run-history-title"
      >
        <header className="run-history-bar">
          <div>
            <h2 id="run-history-title">Execution history</h2>
            <p>
              Newest submissions first. Status filters apply across all pages.
            </p>
          </div>
          <div className="run-history-actions">
            <label>
              <span className="sr-only">Run status</span>
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
              >
                {statusOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button button-secondary"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} />{" "}
              {query.isFetching ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </header>
        <div className="run-history-results" aria-busy={query.isFetching}>
          {query.isPending ? (
            <LoadingState label="Loading execution history" />
          ) : query.isError ? (
            <ErrorState
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : response?.data.length ? (
            <>
              <ol
                className="run-history-list"
                aria-label="Pipeline run results"
              >
                {response.data.map((run) => (
                  <RunRow base={base} key={run.id} run={run} />
                ))}
              </ol>
              {!!response.pagination.total_pages &&
                response.pagination.total_pages > 1 && (
                  <nav
                    className="run-history-pagination"
                    aria-label="Run history pages"
                  >
                    <span>
                      Page {response.pagination.page} of{" "}
                      {response.pagination.total_pages}
                    </span>
                    <div>
                      <button
                        className="button button-secondary button-small"
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage(page - 1)}
                      >
                        <ChevronLeft aria-hidden="true" size={15} /> Previous
                      </button>
                      <button
                        className="button button-secondary button-small"
                        type="button"
                        disabled={page >= response.pagination.total_pages}
                        onClick={() => setPage(page + 1)}
                      >
                        Next <ChevronRight aria-hidden="true" size={15} />
                      </button>
                    </div>
                  </nav>
                )}
            </>
          ) : (
            <EmptyState
              title={
                status
                  ? "No runs with this status"
                  : "No pipeline runs recorded"
              }
              description={
                status
                  ? "Choose another status or clear the filter."
                  : "Runs appear here after a published pipeline is submitted for execution."
              }
              action={
                status ? (
                  <button
                    className="button button-secondary"
                    onClick={reset}
                    type="button"
                  >
                    Clear status filter
                  </button>
                ) : (
                  <Link
                    className="button button-secondary"
                    href={`${base}/pipelines`}
                  >
                    Browse pipelines
                  </Link>
                )
              }
            />
          )}
        </div>
      </section>
    </Page>
  );
}

function RunRow({ base, run }: { base: string; run: PipelineRun }) {
  return (
    <li>
      <div className="run-history-identity">
        <span className="run-history-symbol">
          <CircleDashed aria-hidden="true" size={19} />
        </span>
        <div>
          <Link
            className="table-link"
            href={`${base}/pipeline-runs/${encodeURIComponent(run.id)}`}
            aria-label={`View run ${run.id.slice(0, 8)} for ${run.pipeline_name}`}
          >
            {run.pipeline_name} <ArrowRight aria-hidden="true" size={13} />
          </Link>
          <p>
            <code>{run.id.slice(0, 8)}</code> <span aria-hidden="true">·</span>{" "}
            {run.trigger_type.replaceAll("_", " ")}
          </p>
        </div>
      </div>
      <dl className="run-history-meta">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge status={run.status} />
          </dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>
            <time dateTime={run.created_at}>{formatDate(run.created_at)}</time>
          </dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>
            {run.duration_ms === null
              ? "Not recorded"
              : formatDuration(run.duration_ms)}
          </dd>
        </div>
      </dl>
    </li>
  );
}
