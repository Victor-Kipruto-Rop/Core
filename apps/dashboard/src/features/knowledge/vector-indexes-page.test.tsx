import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VectorIndexesPage } from "./vector-indexes-page";

const f = vi.hoisted(() => ({
  permissions: ["datasets.read"],
  list: vi.fn(),
  stats: vi.fn(),
  jobs: vi.fn(),
  snapshots: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "ws", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(f.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({
  api: {
    knowledgeBases: f.list,
    knowledgeBaseIndexStats: f.stats,
    knowledgeBaseJobs: f.jobs,
    knowledgeBaseSnapshots: f.snapshots,
  },
}));
function show() {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={c}>
      <VectorIndexesPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
describe("vector indexes", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.resetAllMocks();
    f.permissions = ["datasets.read"];
    f.list.mockResolvedValue({
      items: [{ id: "k", name: "Manuals" }],
      limit: 25,
      offset: 0,
      total: 1,
    });
    f.stats.mockResolvedValue({
      provider: "ollama",
      model: "demo",
      dimension: 768,
      point_count: 0,
    });
    f.jobs.mockResolvedValue({ items: [] });
  });
  it("distinguishes an actual zero from unavailable and does not fetch snapshots for a reader", async () => {
    show();
    await screen.findByRole("option", { name: "Manuals" });
    expect(f.stats).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Knowledge base" }), {
      target: { value: "k" },
    });
    expect(await screen.findByText("0")).toBeVisible();
    expect(screen.getByText(/No vector points are visible/)).toBeVisible();
    expect(f.stats).toHaveBeenCalledWith("ws", "k", expect.any(AbortSignal));
    expect(f.snapshots).not.toHaveBeenCalled();
    f.stats.mockRejectedValueOnce(new Error("Index unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh index" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });
  it("does not query indexes without workspace read access", () => {
    f.permissions = [];
    show();
    expect(f.list).not.toHaveBeenCalled();
    expect(f.stats).not.toHaveBeenCalled();
  });
});
