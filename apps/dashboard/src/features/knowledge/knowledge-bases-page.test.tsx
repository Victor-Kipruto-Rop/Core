import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  knowledgeBases: vi.fn(),
  createKnowledgeBase: vi.fn(),
  useWorkspaceScope: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({
  api: {
    knowledgeBases: mocks.knowledgeBases,
    createKnowledgeBase: mocks.createKnowledgeBase,
  },
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: mocks.useWorkspaceScope,
}));

import { KnowledgeBasesPage } from "./knowledge-bases-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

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

describe("knowledge base workspace access", () => {
  it("lists only the active workspace response", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set(["datasets.read"]),
    });
    mocks.knowledgeBases.mockResolvedValue({
      items: [
        {
          id: "kb-1",
          name: "Reports",
          provider: "ollama",
          model: "nomic-embed-text",
          status: "active",
        },
      ],
      total: 1,
    });
    renderPage();
    expect(
      await screen.findByRole("link", { name: "Reports" }),
    ).toHaveAttribute("href", "/w/analytics/knowledge-bases/kb-1");
    await waitFor(() =>
      expect(mocks.knowledgeBases).toHaveBeenCalledWith(
        "workspace-1",
        expect.any(AbortSignal),
      ),
    );
  });

  it("does not request knowledge bases without read permission", () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set(),
    });
    renderPage();
    expect(screen.getByText(/access restricted/i)).toBeVisible();
    expect(mocks.knowledgeBases).not.toHaveBeenCalled();
  });

  it("defaults new knowledge bases to OpenAI without authorizing content export", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set(["datasets.read", "datasets.create"]),
    });
    mocks.knowledgeBases.mockResolvedValue({ items: [], total: 0 });
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Create knowledge base" }),
    );

    expect(screen.getByLabelText("Provider")).toHaveValue("openai");
    expect(screen.getByLabelText("Embedding model")).toHaveValue(
      "text-embedding-3-small",
    );
    expect(screen.getByLabelText("Vector dimension")).toHaveValue(1536);
    expect(
      screen.getByLabelText(
        "Estimated price per million input tokens (micro-USD)",
      ),
    ).toHaveValue(20_000);
    expect(
      screen.getByRole("checkbox", {
        name: /authorize sending document and search text to openai/i,
      }),
    ).not.toBeChecked();
  });
});
