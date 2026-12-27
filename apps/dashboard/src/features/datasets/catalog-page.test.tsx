import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogPage } from "./catalog-page";

const f = vi.hoisted(() => ({
  permissions: [] as string[],
  datasets: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "ws", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(f.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({ api: { datasets: f.datasets } }));
const dataset = {
  id: "d1",
  name: "Order ledger",
  classification: "internal",
  description: "Order evidence",
  business_domain: "Finance",
  storage_layer: "bronze",
  catalog_tags: ["governance"],
};
function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CatalogPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
describe("catalog discovery", () => {
  afterEach(cleanup);
  beforeEach(() => {
    f.permissions = ["datasets.read"];
    f.datasets.mockReset().mockImplementation(async (_, filters) => ({
      data: filters.classification === "restricted" ? [] : [dataset],
      pagination: {
        total_pages: 1,
        total_items: filters.classification === "restricted" ? 0 : 1,
      },
    }));
  });
  it("renders discovered metadata and filters with one server request for the current scope", async () => {
    show();
    expect(
      await screen.findByRole("link", { name: /Order ledger/ }),
    ).toHaveAttribute("href", "/w/analytics/datasets/d1");
    expect(screen.getByText("governance")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search catalog"), {
      target: { value: "  order  " },
    });
    fireEvent.change(screen.getByLabelText("Business domain"), {
      target: { value: "Finance" },
    });
    fireEvent.change(screen.getByLabelText("Classification"), {
      target: { value: "restricted" },
    });
    expect(
      await screen.findByText("No matching catalog entries"),
    ).toBeVisible();
    expect(f.datasets).toHaveBeenLastCalledWith(
      "ws",
      expect.objectContaining({
        search: "order",
        businessDomain: "Finance",
        classification: "restricted",
        page: 1,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show all entries" }));
    expect(
      await screen.findByRole("link", { name: /Order ledger/ }),
    ).toBeVisible();
  });
  it("does not query catalog rows without dataset access", () => {
    f.permissions = [];
    show();
    expect(f.datasets).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
  });
});
