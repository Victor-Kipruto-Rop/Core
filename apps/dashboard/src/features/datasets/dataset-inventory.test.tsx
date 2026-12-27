import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatasetInventory } from "./dataset-inventory";

const fixture = vi.hoisted(() => ({
  permissions: [] as string[],
  datasets: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "tenant-1", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(fixture.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({ api: { datasets: fixture.datasets } }));
const dataset = {
  id: "data-1",
  name: "Orders archive",
  description: null,
  record_count: 0,
  size_bytes: null,
  updated_at: "2026-12-22T10:00:00Z",
  status: "registered",
  storage_layer: "bronze",
  dataset_type: "tabular",
};
function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <DatasetInventory workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
describe("dataset inventory", () => {
  afterEach(cleanup);
  beforeEach(() => {
    fixture.permissions = ["datasets.read"];
    fixture.datasets.mockReset().mockImplementation(async (_, filter) => ({
      data: filter.status === "ready" || filter.search ? [] : [dataset],
      pagination: {
        total_items: filter.status === "ready" || filter.search ? 0 : 1,
        total_pages: 1,
      },
    }));
  });
  it("uses actual metadata, retains a zero count, and does not expose inaccessible source navigation", async () => {
    show();
    expect(
      await screen.findByRole("link", { name: /Orders archive/ }),
    ).toHaveAttribute("href", "/w/analytics/datasets/data-1");
    expect(screen.getByText("0 / Unavailable")).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "View data sources" }),
    ).not.toBeInTheDocument();
  });
  it("keeps filters available with no results and sends status to the backend", async () => {
    show();
    const filter = screen.getByRole("combobox", { name: "Dataset status" });
    fireEvent.change(filter, { target: { value: "ready" } });
    expect(await screen.findByText("No matching datasets")).toBeVisible();
    expect(filter).toBeVisible();
    expect(fixture.datasets).toHaveBeenLastCalledWith(
      "tenant-1",
      expect.objectContaining({ status: "ready", page: 1 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show all datasets" }));
    expect(
      await screen.findByRole("link", { name: /Orders archive/ }),
    ).toBeVisible();
  });
  it("does not fetch data when dataset read access is denied", () => {
    fixture.permissions = [];
    show();
    expect(fixture.datasets).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
  });
});
