import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PipelineHealth } from "./pipeline-health";
import type { MonitoringRun } from "@/lib/api/client";

const base: MonitoringRun = {
  id: "queued",
  pipeline_id: "pipeline",
  pipeline_name: "Synthetic pipeline",
  status: "queued",
  trigger_type: "manual",
  created_at: "2026-12-22T12:00:00Z",
  started_at: null,
  completed_at: null,
  duration_ms: null,
  records_extracted: 0,
  records_processed: 0,
  records_failed: 0,
  measured_records: null,
};
afterEach(cleanup);

it("separates absent counters from measured zero and does not expose detail links without pipeline access", () => {
  const failed = {
    ...base,
    id: "failed",
    status: "failed",
    measured_records: { extracted: 0, processed: 0, failed: 0 },
  };
  render(
    <PipelineHealth
      runs={[base, failed]}
      period="24h"
      workspaceSlug="sandbox"
      canOpen={false}
    />,
  );
  expect(screen.queryByRole("link", { name: /open run/i })).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Run status" }), {
    target: { value: "failed" },
  });
  const visible = within(
    screen.getByRole("list", { name: "Observed pipeline runs" }),
  ).getByRole("listitem");
  expect(within(visible).getAllByText("0", { exact: true })).toHaveLength(2);
  fireEvent.change(screen.getByRole("combobox", { name: "Run status" }), {
    target: { value: "queued" },
  });
  expect(
    within(
      screen.getByRole("list", { name: "Observed pipeline runs" }),
    ).getAllByText("Not measured", { exact: true }),
  ).toHaveLength(3);
});
