import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PipelineRunsPage } from "./pipeline-runs-page";

const fixture = vi.hoisted(() => ({
  runs: vi.fn(),
  permissions: ["pipelines.read"],
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-test", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(fixture.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({ api: { pipelineRuns: fixture.runs } }));
const row = {
  id: "7c235676-5804-4776-a03c-d6576cf54325",
  pipeline_name: "Order import",
  trigger_type: "manual",
  status: "succeeded",
  created_at: "2026-12-22T10:00:00Z",
  duration_ms: 2400,
};

function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PipelineRunsPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}

describe("pipeline run history", () => {
  afterEach(cleanup);
  beforeEach(() => {
    fixture.permissions = ["pipelines.read"];
    fixture.runs
      .mockReset()
      .mockImplementation(async (_, { page, status }) => ({
        data: status === "failed" ? [] : [row],
        pagination: {
          page,
          total_pages: status === "failed" ? 0 : 2,
          total_items: status === "failed" ? 0 : 34,
        },
      }));
  });
  it("shows the server total and links to a persisted run", async () => {
    show();
    expect(
      await screen.findByRole("link", { name: /View run 7c235676/ }),
    ).toHaveAttribute("href", `/w/analytics/pipeline-runs/${row.id}`);
    expect(screen.getByText("34")).toBeVisible();
    expect(screen.getByText("2s")).toBeVisible();
  });
  it("requests server filters on the first page and can recover from empty results", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByText("Page 2 of 2")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Run status" }), {
      target: { value: "failed" },
    });
    expect(await screen.findByText("No runs with this status")).toBeVisible();
    expect(fixture.runs).toHaveBeenLastCalledWith(
      "workspace-test",
      expect.objectContaining({ status: "failed", page: 1 }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Clear status filter" }),
    );
    expect(await screen.findByRole("link", { name: /View run/ })).toBeVisible();
  });
  it("retries the current result from Core rather than inventing an empty count", async () => {
    fixture.runs.mockRejectedValueOnce(
      new Error("Execution history unavailable"),
    );
    show();
    expect(
      await screen.findByRole("alert"),
    ).toBeVisible();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByText("34")).toBeVisible());
  });
  it("does not fetch execution history without pipeline read permission", () => {
    fixture.permissions = [];
    show();
    expect(fixture.runs).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("combobox", { name: "Run status" }),
    ).not.toBeInTheDocument();
  });
});
