import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  monitoringSummary: vi.fn(),
  useWorkspaceScope: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    monitoringSummary: mocks.monitoringSummary,
  },
}));

vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: mocks.useWorkspaceScope,
}));

import { MonitoringPage } from "./monitoring-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MonitoringPage section="monitoring" workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}

describe("MonitoringPage", () => {
  it("shows operational measures returned for the active workspace", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1", slug: "analytics" },
      permissions: new Set(["monitoring.read"]),
    });
    mocks.monitoringSummary.mockResolvedValue({
      data: {
        period: "24h",
        observed_at: "2026-03-19T10:00:00Z",
        source: "workspace_database_records",
        pipeline: {
          run_count: 40,
          by_status: { succeeded: 39, failed: 1 },
          success_rate: 0.975,
          terminal_run_count: 40,
          runs_with_metrics: 39,
          records_extracted: 20000,
          records_processed: 18900,
          records_failed: 100,
          average_execution_ms: 1200,
        },
        ingestion: {
          run_count: 3,
          by_status: { succeeded: 3 },
          records_extracted: 20000,
          batches_written: 12,
        },
        processing: {
          run_count: 2,
          by_status: { succeeded: 2 },
          input_records: 20000,
          valid_records: 19800,
          quarantined_records: 200,
        },
        storage: { catalogued_objects: 8, catalogued_bytes: 4096 },
        catalog: {
          datasets: 4,
          classified_fields: 16,
          schema_changes: 1,
        },
      },
    });

    renderPage();

    expect(await screen.findByRole("heading", { name: "97.5%" })).toBeVisible();
    expect(screen.getByText("18,900")).toBeVisible();
    expect(screen.getByText("39 of 40 runs reported metrics")).toBeVisible();
    expect(screen.getByRole("link", { name: "Services" })).toHaveAttribute(
      "href",
      "/w/analytics/monitoring/services",
    );
    await waitFor(() =>
      expect(mocks.monitoringSummary).toHaveBeenCalledWith(
        "workspace-1",
        "24h",
        expect.any(AbortSignal),
      ),
    );
  });

  it("does not fetch monitoring data without workspace permission", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1", slug: "analytics" },
      permissions: new Set(["pipelines.read"]),
    });

    renderPage();

    expect(
      screen.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
    expect(mocks.monitoringSummary).not.toHaveBeenCalled();
  });
});
