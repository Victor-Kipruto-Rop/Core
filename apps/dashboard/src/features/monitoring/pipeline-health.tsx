"use client";

import { useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate } from "@/lib/format";
import type { MonitoringPeriod, MonitoringRun } from "@/lib/api/client";
import "./pipeline-health.css";

export function PipelineHealth({
  runs,
  period,
  workspaceSlug,
  canOpen,
}: {
  runs: MonitoringRun[];
  period: MonitoringPeriod;
  workspaceSlug: string;
  canOpen: boolean;
}) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const states = [...new Set(runs.map((run) => run.status))].sort();
  const visible = runs.filter(
    (run) =>
      (!status || status === run.status) &&
      run.pipeline_name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const measured = runs.filter((run) => run.measured_records != null).length;
  return (
    <Section
      title="Recent pipeline runs"
      description={`Latest ${runs.length.toLocaleString()} recorded runs created in the ${period} window, up to 100. Filters apply to these returned runs.`}
    >
      <dl className="pipeline-health-totals">
        <div>
          <dt>Returned runs</dt>
          <dd>{runs.length}</dd>
        </div>
        <div>
          <dt>Failed among returned runs</dt>
          <dd>{runs.filter((run) => run.status === "failed").length}</dd>
        </div>
        <div>
          <dt>Reported record metrics</dt>
          <dd>
            {measured} of {runs.length}
          </dd>
        </div>
      </dl>
      <div className="pipeline-health-filters">
        <label className="form-field">
          <span>Find a pipeline</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Run status</span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">All statuses</option>
            {states.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </label>
      </div>
      {visible.length === 0 ? (
        <EmptyState
          title="No runs match"
          description="Clear the filters or select another time window."
        />
      ) : (
        <ul
          className="pipeline-health-results"
          aria-label="Observed pipeline runs"
        >
          {visible.map((run) => (
            <li key={run.id}>
              <div>
                <h3>{run.pipeline_name}</h3>
                <p className="pipeline-health-run">
                  <StatusBadge status={run.status} />{" "}
                  <span>{run.trigger_type}</span>
                </p>
                {canOpen && (
                  <Link
                    href={`/w/${encodeURIComponent(workspaceSlug)}/pipeline-runs/${encodeURIComponent(run.id)}`}
                    className="text-button"
                  >
                    Open run{" "}
                    <span className="sr-only">
                      {run.pipeline_name} {run.status}
                    </span>
                  </Link>
                )}
              </div>
              <dl>
                <div>
                  <dt>Created</dt>
                  <dd>{formatDate(run.created_at)}</dd>
                </div>
                <div>
                  <dt>Started</dt>
                  <dd>
                    {run.started_at
                      ? formatDate(run.started_at)
                      : "Not recorded"}
                  </dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>
                    {run.duration_ms == null
                      ? "Not measured"
                      : `${(run.duration_ms / 1000).toFixed(2)} s`}
                  </dd>
                </div>
                <div>
                  <dt>Records processed</dt>
                  <dd>
                    {run.measured_records?.processed.toLocaleString() ??
                      "Not measured"}
                  </dd>
                </div>
                <div>
                  <dt>Records failed</dt>
                  <dd>
                    {run.measured_records?.failed.toLocaleString() ??
                      "Not measured"}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
