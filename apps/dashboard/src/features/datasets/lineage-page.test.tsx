import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LineagePage } from "./lineage-page";
const f = vi.hoisted(() => ({
  permissions: ["datasets.read"],
  datasets: vi.fn(),
  graph: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "w1", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(f.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({
  api: { datasets: f.datasets, datasetLineage: f.graph },
}));
function show() {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={c}>
      <LineagePage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
describe("data lineage", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.resetAllMocks();
    f.permissions = ["datasets.read"];
    f.datasets.mockResolvedValue({
      data: [{ id: "d", name: "Orders" }],
      pagination: { total_pages: 1, total_items: 1 },
    });
    f.graph.mockResolvedValue({
      truncated: true,
      nodes: [
        { id: "d", type: "dataset", label: "Orders" },
        { id: "s", type: "data_source", label: "Order source" },
        { id: "v", type: "dataset_version", label: "Version 1" },
      ],
      edges: [
        { source: "s", target: "d", type: "source" },
        { source: "v", target: "d", type: "version_of" },
      ],
    });
  });
  it("loads scoped graph only after selection and filters recorded edges", async () => {
    show();
    await screen.findByRole("option", { name: "Orders" });
    expect(f.graph).not.toHaveBeenCalled();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Dataset", exact: true }),
      { target: { value: "d" } },
    );
    expect(await screen.findByText("2 of 2 relationships shown")).toBeVisible();
    expect(screen.getByText(/Core returned a limited graph/)).toBeVisible();
    expect(f.graph).toHaveBeenCalledWith("w1", "d", expect.any(AbortSignal));
    fireEvent.change(screen.getByRole("combobox", { name: "Relationship" }), {
      target: { value: "version_of" },
    });
    const list = within(screen.getByRole("list", { name: "Recorded lineage" }));
    expect(list.queryByText("Order source")).not.toBeInTheDocument();
    expect(list.getByText("Version 1")).toBeVisible();
  });
  it("does not fetch dataset choices without read permission", () => {
    f.permissions = [];
    show();
    expect(f.datasets).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
  });
});
