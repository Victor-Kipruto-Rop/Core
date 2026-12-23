"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AuditLog, PipelineRun } from "@/lib/api/client";

export function LiveOverviewCharts({
  auditEvents,
  runs,
  canViewActivity,
  canViewRuns,
  activityMessage,
  runsMessage,
}: {
  auditEvents: AuditLog[];
  runs: PipelineRun[];
  canViewActivity: boolean;
  canViewRuns: boolean;
  activityMessage?: string;
  runsMessage?: string;
}) {
  const today = new Date();
  const activity = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today);
    day.setUTCHours(0, 0, 0, 0);
    day.setUTCDate(day.getUTCDate() - 6 + index);
    const key = day.toISOString().slice(0, 10);
    return {
      day: day.toLocaleDateString(undefined, {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
      }),
      count: auditEvents.filter((event) => event.created_at.startsWith(key))
        .length,
    };
  });
  const counts = new Map<string, number>();
  for (const run of runs)
    counts.set(run.status, (counts.get(run.status) ?? 0) + 1);
  const outcomes = Array.from(counts, ([status, count]) => ({
    status: status.replaceAll("_", " "),
    count,
  })).sort(
    (left, right) =>
      right.count - left.count || left.status.localeCompare(right.status),
  );
  const tooltipStyle = {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    color: "var(--color-foreground)",
    borderRadius: 8,
  };
  return (
    <div className="live-chart-grid">
      <section className="live-chart-panel" aria-label="Workspace activity">
        <div className="live-chart-heading">
          <h2>Workspace activity</h2>
          <small>7 UTC days · latest audit page</small>
        </div>
        {!canViewActivity ? (
          <p className="live-chart-message">
            {activityMessage ?? "Audit access is restricted."}
          </p>
        ) : (
          <div
            className="live-chart-canvas"
            role="img"
            aria-label="Workspace activity over 7 days from the latest audit page"
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={activity}>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis
                  dataKey="day"
                  stroke="var(--color-muted-foreground)"
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="var(--color-muted-foreground)"
                  tickLine={false}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke="var(--overview-chart-accent, var(--color-foreground))"
                  isAnimationActive={false}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
      <section className="live-chart-panel" aria-label="Pipeline run outcomes">
        <div className="live-chart-heading">
          <h2>Pipeline run outcomes</h2>
          <small>Latest {runs.length} recorded runs</small>
        </div>
        {!canViewRuns ? (
          <p className="live-chart-message">
            {runsMessage ?? "Pipeline run access is restricted."}
          </p>
        ) : runs.length === 0 ? (
          <p className="live-chart-message">No recorded runs to chart yet.</p>
        ) : (
          <div
            className="live-chart-canvas"
            role="img"
            aria-label={`Pipeline run outcomes from the latest run page: ${outcomes.map(({ status, count }) => `${status} ${count}`).join(", ")}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={outcomes}>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis
                  dataKey="status"
                  stroke="var(--color-muted-foreground)"
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="var(--color-muted-foreground)"
                  tickLine={false}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  dataKey="count"
                  fill="var(--overview-chart-accent, var(--color-foreground))"
                  isAnimationActive={false}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
