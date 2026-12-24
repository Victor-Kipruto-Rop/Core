import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DataOperationsView } from "./data-operations";
import type { MonitoringSummary } from "@/lib/api/client";

it("distinguishes an unfinished ingest from zero records in a completed processing run", () => {
  const summary: MonitoringSummary = {
    period: "1h",
    observed_at: "2026-12-22T10:00:00Z",
    source: "workspace_database_records",
    pipeline: {
      run_count: 0,
      by_status: {},
      success_rate: null,
      records_extracted: 0,
      records_processed: 0,
      records_failed: 0,
      average_execution_ms: null,
    },
    ingestion: {
      run_count: 1,
      by_status: { queued: 1 },
      records_extracted: 0,
      batches_written: 0,
      runs_with_output_evidence: 0,
    },
    processing: {
      run_count: 1,
      by_status: { completed: 1 },
      input_records: 0,
      valid_records: 0,
      quarantined_records: 0,
      completed_output_runs: 1,
      completed_valid_records: 0,
      completed_quarantined_records: 0,
    },
    storage: { catalogued_objects: 0, catalogued_bytes: 0 },
    catalog: { datasets: 0, classified_fields: 0, schema_changes: 0 },
  };
  render(<DataOperationsView summary={summary} />);
  expect(
    screen.getByText("Records extracted").nextElementSibling,
  ).toHaveTextContent("Not measured");
  expect(
    screen.getByText("Valid records").nextElementSibling,
  ).toHaveTextContent(/^0$/);
  expect(
    screen.getByText("Catalogued objects").nextElementSibling,
  ).toHaveTextContent(/^0$/);
});
