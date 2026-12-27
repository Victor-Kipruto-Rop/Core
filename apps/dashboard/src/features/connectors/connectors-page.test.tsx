import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConnectorsPage } from "./connectors-page";

const mocked = vi.hoisted(() => ({
  read: true,
  connectors: vi.fn(),
}));

vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-research" },
    accessQuery: { isPending: false },
    permissions: new Set(
      mocked.read ? ["connectors.read", "data_sources.read"] : [],
    ),
  }),
}));
vi.mock("@/lib/api/client", () => ({ api: { connectors: mocked.connectors } }));

afterEach(() => {
  cleanup();
  mocked.connectors.mockReset();
  mocked.read = true;
});

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ConnectorsPage workspaceSlug="research" />
    </QueryClientProvider>,
  );
}

it("uses executable capabilities, filters the real registry, and does not advertise planned operations", async () => {
  const base = {
    description: null,
    version: "1",
    capabilities: { full_refresh: true, preview: true },
  };
  mocked.connectors.mockResolvedValue([
    {
      ...base,
      id: "csv",
      key: "csv",
      name: "CSV file",
      status: "implemented",
      category: "file",
    },
    {
      ...base,
      id: "plan",
      key: "later-connector",
      name: "Future API",
      status: "planned",
      category: "api",
    },
    {
      ...base,
      id: "off",
      key: "unavailable-connector",
      name: "Inactive database",
      status: "disabled",
      category: "database",
    },
  ]);
  mount();
  expect(
    await screen.findByRole("heading", { name: "CSV file" }),
  ).toBeInTheDocument();
  const ops = screen.getByRole("list", { name: "Operations for CSV file" });
  expect(within(ops).getByText("Preview")).toBeInTheDocument();
  expect(
    screen.queryByRole("list", { name: "Operations for Future API" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Planned 1/ }));
  expect(
    screen.getByRole("heading", { name: "Future API" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "CSV file" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Category" }), {
    target: { value: "file" },
  });
  expect(screen.getByRole("heading", { name: "CSV file" })).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Future API" }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Search" }), {
    target: { value: "nothing" },
  });
  expect(
    screen.getByRole("heading", { name: "No matching connectors" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "View data sources" }),
  ).toHaveAttribute("href", "/w/research/data-sources");
});

it("does not fetch the catalog without connectors.read", () => {
  mocked.read = false;
  mount();
  expect(screen.getByText(/access restricted/i)).toBeInTheDocument();
  expect(mocked.connectors).not.toHaveBeenCalled();
});
