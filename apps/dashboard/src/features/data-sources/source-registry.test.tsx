import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DataSourcesPage } from "./data-sources-page";

const mock = vi.hoisted(() => ({
  permissions: new Set(["data_sources.read", "connectors.read"]),
  sources: vi.fn(),
  connectors: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-test", name: "Reporting" },
    permissions: mock.permissions,
    accessQuery: { data: { role: "viewer" } },
  }),
}));
vi.mock("@/lib/api/client", () => ({
  api: { dataSources: mock.sources, connectors: mock.connectors },
}));

afterEach(() => {
  cleanup();
  mock.sources.mockReset();
  mock.connectors.mockReset();
});

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <DataSourcesPage workspaceSlug="reporting" />
    </QueryClientProvider>,
  );
}

it("shows the server total, preserves permission-aware links, and searches the workspace API", async () => {
  mock.connectors.mockResolvedValue([{ id: "csv", name: "CSV file" }]);
  mock.sources.mockImplementation(
    (
      _workspace: string,
      _page: number,
      _signal: AbortSignal,
      search: string,
    ) => ({
      data:
        search === "missing"
          ? []
          : [
              {
                id: "orders",
                name: "Orders source",
                connector_id: "csv",
                sync_mode: "full_refresh",
                status: "active",
                updated_at: "2026-12-10T12:00:00Z",
              },
            ],
      pagination: {
        page: 1,
        page_size: 25,
        total_items: search ? 0 : 28,
        total_pages: search ? 0 : 2,
      },
    }),
  );
  mount();
  expect(await screen.findByText("28 registered sources")).toBeInTheDocument();
  expect(screen.getByText("Orders source")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Browse connectors" }),
  ).toHaveAttribute("href", "/w/reporting/connectors");
  expect(
    screen.queryByRole("button", { name: "New data source" }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Search table" }), {
    target: { value: "missing" },
  });
  await waitFor(() =>
    expect(mock.sources).toHaveBeenLastCalledWith(
      "workspace-test",
      1,
      expect.any(AbortSignal),
      "missing",
    ),
  );
  expect(await screen.findByText("0 matching sources")).toBeInTheDocument();
  expect(
    screen.getByText("No data sources match the current search."),
  ).toBeInTheDocument();
});
