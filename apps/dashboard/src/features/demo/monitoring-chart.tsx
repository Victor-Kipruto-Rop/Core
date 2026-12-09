"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
const data = [42, 53, 49, 68, 61, 82, 75, 91, 78, 86, 69, 93].map(
  (value, index) => ({ period: `${index + 1}`, value }),
);
export function MonitoringChart() {
  return (
    <div
      aria-label="Illustrative operational activity, twelve periods"
      className="demo-rechart"
      role="img"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="period" stroke="var(--color-muted-foreground)" />
          <YAxis stroke="var(--color-muted-foreground)" />
          <Tooltip
            contentStyle={{
              background: "var(--color-surface)",
              border: "1px solid var(--color-border)",
              color: "var(--color-foreground)",
            }}
          />
          <Bar
            dataKey="value"
            fill="var(--color-foreground)"
            radius={[3, 3, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
