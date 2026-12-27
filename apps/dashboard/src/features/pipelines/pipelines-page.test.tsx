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
import { PipelinesPage } from "./pipelines-page";

const fixtures = vi.hoisted(() => ({
  permissions: [] as string[],
  pipelines: vi.fn(),
  sources: vi.fn(),
  templates: vi.fn(),
  create: vi.fn(),
  createFromTemplate: vi.fn(),
  push: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fixtures.push }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-1", slug: "analytics", name: "Analytics" },
    accessQuery: { isPending: false },
    workspaceQuery: { isPending: false },
    permissions: new Set(fixtures.permissions),
  }),
}));
vi.mock("@/lib/notifications", () => ({
  notify: { success: vi.fn(), fromError: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({
  api: {
    pipelines: fixtures.pipelines,
    pipelineTemplates: fixtures.templates,
    dataSources: fixtures.sources,
    createPipeline: fixtures.create,
    createPipelineFromTemplate: fixtures.createFromTemplate,
  },
}));
const pipeline = {
  id: "workflow-1",
  name: "Order import",
  description: "Import the daily order file",
  status: "active",
  current_version_id: "version-2",
  published_version_id: "version-1",
  updated_at: "2026-12-22T06:00:00Z",
};
const result = (data: unknown[], page = 1, total = data.length) => ({
  data,
  pagination: {
    page,
    page_size: 25,
    total_items: total,
    total_pages: Math.ceil(total / 25),
  },
});
function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PipelinesPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}

describe("pipeline registry", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.resetAllMocks();
    fixtures.permissions = ["pipelines.read"];
    fixtures.pipelines.mockImplementation(async (_, options) =>
      result(options.search ? [] : [pipeline]),
    );
    fixtures.templates.mockResolvedValue([
      {
        key: "extract",
        name: "Source extract",
        description: "Read source",
        node_types: ["source.extract"],
        required_config: ["source_id"],
      },
    ]);
    fixtures.sources.mockImplementation(async (_, page: number) =>
      result([{ id: `source-${page}`, name: `Source ${page}` }], page, 26),
    );
  });
  it("shows server state and no write controls to a reader", async () => {
    show();
    expect(
      await screen.findByRole("link", { name: /Order import/ }),
    ).toHaveAttribute("href", "/w/analytics/pipelines/workflow-1");
    expect(screen.getByText("Published version")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "New pipeline" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create from template" }),
    ).not.toBeInTheDocument();
    expect(fixtures.templates).not.toHaveBeenCalled();
    expect(fixtures.create).not.toHaveBeenCalled();
  });
  it("keeps search available with zero results and resets to the registry", async () => {
    show();
    const field = screen.getByRole("textbox", { name: "Search pipelines" });
    fireEvent.change(field, { target: { value: "absent" } });
    expect(await screen.findByText("No matching pipelines")).toBeVisible();
    expect(fixtures.pipelines).toHaveBeenLastCalledWith(
      "workspace-1",
      expect.objectContaining({ page: 1, search: "absent" }),
    );
    expect(field).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(
      await screen.findByRole("link", { name: /Order import/ }),
    ).toBeVisible();
  });
  it("can choose a source beyond the first page and instantiates the selected template", async () => {
    fixtures.permissions.push("pipelines.create", "data_sources.read");
    fixtures.createFromTemplate.mockResolvedValue({
      data: { pipeline: { id: "created-1" } },
    });
    show();
    expect(fixtures.sources).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Create from template" }),
    );
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("button", { name: "Next" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "Pipeline name" }), {
      target: { value: "  Import expenses  " },
    });
    const option = await dialog.findByRole("option", { name: "Source 2" });
    expect(
      dialog.getByRole("button", { name: "Create pipeline" }),
    ).toBeDisabled();
    fireEvent.change(dialog.getByRole("combobox", { name: "Data source" }), {
      target: { value: option.getAttribute("value") },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create pipeline" }));
    await waitFor(() =>
      expect(fixtures.createFromTemplate).toHaveBeenCalledWith(
        "workspace-1",
        "extract",
        { name: "Import expenses", source_id: "source-2" },
      ),
    );
    await waitFor(() =>
      expect(fixtures.push).toHaveBeenCalledWith(
        "/w/analytics/pipelines/created-1",
      ),
    );
  });
  it("does not query pipelines without read permission", () => {
    fixtures.permissions = ["pipelines.create"];
    show();
    expect(fixtures.pipelines).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "New pipeline" }),
    ).not.toBeInTheDocument();
  });
  it("lets a creator without source access create a blank draft but not use templates", () => {
    fixtures.permissions.push("pipelines.create");
    show();
    expect(screen.getByRole("button", { name: "New pipeline" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Create from template" }),
    ).not.toBeInTheDocument();
  });
});
