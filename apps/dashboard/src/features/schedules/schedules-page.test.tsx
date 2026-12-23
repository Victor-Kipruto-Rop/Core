import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SchedulesPage } from "./schedules-page";

const fixture = vi.hoisted(() => ({
  permissions: [] as string[],
  pipelines: vi.fn(),
  detail: vi.fn(),
  schedules: vi.fn(),
  update: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-test", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(fixture.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({
  api: {
    pipelines: fixture.pipelines,
    pipeline: fixture.detail,
    pipelineSchedules: fixture.schedules,
    updatePipelineSchedule: fixture.update,
  },
}));
const selection = [
  { id: "orders", name: "Orders" },
  { id: "payments", name: "Payments" },
];
const row = {
  id: "schedule-one",
  pipeline_id: "orders",
  enabled: true,
  cron_expression: "0 6 * * *",
  timezone: "Africa/Nairobi",
  next_run_at: "2026-12-23T03:00:00Z",
  misfire_policy: "skip",
  overlap_policy: "queue",
};

function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SchedulesPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
async function choose(id = "orders") {
  await screen.findByRole("option", { name: "Orders" });
  fireEvent.change(screen.getByRole("combobox", { name: "Pipeline" }), {
    target: { value: id },
  });
}

describe("schedule console", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.resetAllMocks();
    fixture.permissions = ["pipelines.read"];
    fixture.pipelines.mockResolvedValue({
      data: selection,
      pagination: { total_items: 2, total_pages: 1 },
    });
    fixture.detail.mockResolvedValue({
      data: { status: "published", published_version_id: "version-1" },
    });
    fixture.schedules.mockImplementation(async (_, id: string) =>
      id === "orders" ? [row] : [],
    );
  });
  it("only queries the selected workspace pipeline and formats time in the schedule zone", async () => {
    show();
    expect(fixture.schedules).not.toHaveBeenCalled();
    await choose();
    expect(await screen.findByText("0 6 * * *")).toBeVisible();
    expect(fixture.schedules).toHaveBeenCalledWith(
      "workspace-test",
      "orders",
      expect.any(AbortSignal),
    );
    expect(screen.getByText(/6:00 AM/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Open pipeline" })).toHaveAttribute(
      "href",
      "/w/analytics/pipelines/orders#schedules",
    );
    expect(
      screen.queryByRole("button", { name: "Pause schedule" }),
    ).not.toBeInTheDocument();
    await choose("payments");
    expect(await screen.findByText("No schedules configured")).toBeVisible();
    expect(screen.queryByText("0 6 * * *")).not.toBeInTheDocument();
  });
  it("requires explicit confirmation and persists the pause through the scoped API", async () => {
    fixture.permissions.push("pipelines.update");
    fixture.update.mockImplementation(async () => {
      const paused = { ...row, enabled: false, next_run_at: null };
      fixture.schedules.mockResolvedValue([paused]);
      return { data: paused };
    });
    show();
    await choose();
    fireEvent.click(
      await screen.findByRole("button", { name: "Pause schedule" }),
    );
    expect(fixture.update).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Confirm pause" }));
    await waitFor(() =>
      expect(fixture.update).toHaveBeenCalledWith(
        "workspace-test",
        "orders",
        "schedule-one",
        { enabled: false },
      ),
    );
    expect(await screen.findByText("Schedule paused.")).toBeVisible();
    expect(screen.getByText("Not scheduled")).toBeVisible();
  });
  it("does not offer enabling a schedule on an unpublished pipeline", async () => {
    fixture.permissions.push("pipelines.update");
    fixture.detail.mockResolvedValue({
      data: { status: "draft", published_version_id: null },
    });
    fixture.schedules.mockResolvedValue([
      { ...row, enabled: false, next_run_at: null },
    ]);
    show();
    await choose();
    expect(
      await screen.findByText(
        "Publish this pipeline before enabling a schedule.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Enable schedule" }),
    ).toBeDisabled();
  });
});
