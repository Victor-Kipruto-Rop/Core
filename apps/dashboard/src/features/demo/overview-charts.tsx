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
import type { DemoState } from "./model";

export function OverviewCharts({
  state,
  days,
}: {
  state: DemoState;
  days: number;
}) {
  const events = state.audit.filter(
    (entry) => entry.workspaceId === state.activeWorkspaceId,
  );
  const today = new Date();
  const activity = Array.from({ length: days }, (_, index) => {
    const day = new Date(today);
    day.setUTCHours(0, 0, 0, 0);
    day.setUTCDate(day.getUTCDate() - days + index + 1);
    const key = day.toISOString().slice(0, 10);
    return {
      day: day.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      }),
      count: events.filter((entry) => entry.createdAt.startsWith(key)).length,
    };
  });
  const runs = state.items.filter(
    (item) =>
      item.workspaceId === state.activeWorkspaceId &&
      item.section === "pipeline-runs",
  );
  const outcomes = ["completed", "running", "failed", "pending"].map(
    (status) => ({
      status,
      count: runs.filter((run) => run.status === status).length,
    }),
  );
  const commonTooltip = {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    color: "var(--color-foreground)",
    borderRadius: 8,
  };
  return (
    <div className="demo-overview-grid demo-chart-grid">
      <section className="demo-panel">
        <div className="demo-chart-heading">
          <h2>Workspace activity</h2>
          <small>{days} days · recorded demonstration actions</small>
        </div>
        <div
          className="demo-rechart"
          role="img"
          aria-label={`Workspace activity over ${days} days`}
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
              <Tooltip contentStyle={commonTooltip} />
              <Line
                type="monotone"
                dataKey="count"
                stroke="var(--color-foreground)"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="demo-panel">
        <div className="demo-chart-heading">
          <h2>Pipeline run outcomes</h2>
          <small>Counts from local demonstration records</small>
        </div>
        <div
          className="demo-rechart"
          role="img"
          aria-label="Pipeline run outcomes"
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
              <Tooltip contentStyle={commonTooltip} />
              <Bar
                dataKey="count"
                fill="var(--color-foreground)"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
