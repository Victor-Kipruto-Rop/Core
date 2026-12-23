import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnowledgeBasesPage } from "./knowledge-bases-page";
const fixture = vi.hoisted(() => ({
  permissions: [] as string[],
  list: vi.fn(),
  create: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "ws", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(fixture.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({
  api: { knowledgeBases: fixture.list, createKnowledgeBase: fixture.create },
}));
function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <KnowledgeBasesPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
describe("knowledge registry", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.resetAllMocks();
    fixture.permissions = ["datasets.read"];
    fixture.list.mockImplementation(async (_, __, offset = 0) => ({
      items: [
        {
          id: "k1",
          name: "Handbook",
          provider: "ollama",
          model: "nomic-embed-text",
          dimension: 768,
          status: "active",
        },
      ],
      total: 26,
      limit: 25,
      offset,
    }));
  });
  it("reads actual index metadata and pages with the backend offset for a reader", async () => {
    renderPage();
    expect(
      await screen.findByRole("link", { name: /Handbook/ }),
    ).toHaveAttribute("href", "/w/analytics/knowledge-bases/k1");
    expect(
      screen.queryByRole("button", { name: "Create knowledge base" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Page 2 of 2")).toBeVisible();
    expect(fixture.list).toHaveBeenLastCalledWith(
      "ws",
      expect.any(AbortSignal),
      25,
    );
  });
  it("defaults to local embeddings and does not submit an external provider without consent", () => {
    fixture.permissions.push("datasets.create");
    renderPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Create knowledge base" }),
    );
    const form = within(screen.getByRole("dialog"));
    expect(form.getByLabelText("Provider")).toHaveValue("ollama");
    expect(form.getByLabelText("Embedding model")).toHaveValue(
      "nomic-embed-text",
    );
    expect(form.getByLabelText("Vector dimension")).toHaveValue(768);
    expect(
      form.getByLabelText(
        "Configured budget estimate per million input tokens (micro-USD)",
      ),
    ).toHaveValue(0);
    fireEvent.change(form.getByLabelText("Name"), {
      target: { value: "Workspace manuals" },
    });
    fireEvent.change(form.getByLabelText("Provider"), {
      target: { value: "openai" },
    });
    expect(
      form.getByRole("checkbox", {
        name: /authorize sending document and search text to openai/i,
      }),
    ).not.toBeChecked();
    expect(form.getByRole("button", { name: /^Create$/ })).toBeDisabled();
    expect(fixture.create).not.toHaveBeenCalled();
  });
  it("does not request knowledge bases without workspace read permission", () => {
    fixture.permissions = [];
    renderPage();
    expect(
      screen.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
    expect(fixture.list).not.toHaveBeenCalled();
  });
});
