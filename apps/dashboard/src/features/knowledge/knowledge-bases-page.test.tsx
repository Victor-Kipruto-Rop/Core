import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  knowledgeBases: vi.fn(),
  useWorkspaceScope: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({
  api: { knowledgeBases: mocks.knowledgeBases },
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
});
