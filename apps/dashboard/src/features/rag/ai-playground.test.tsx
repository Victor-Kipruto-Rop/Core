import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  knowledgeBases: vi.fn(),
  retrieveRagEvidence: vi.fn(),
  scope: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ api: mocks }));
vi.mock("../workspaces/hooks", () => ({ useWorkspaceScope: mocks.scope }));

import { AIPlayground } from "./ai-playground";

beforeEach(() => {
  mocks.scope.mockReturnValue({
    workspace: { id: "ws", slug: "analytics" },
    workspaceQuery: {},
    accessQuery: {},
    permissions: new Set(["datasets.read"]),
  });
  mocks.knowledgeBases.mockResolvedValue({
    items: [
      {
        id: "internal",
        name: "Operations",
        status: "active",
        provider: "ollama",
      },
      {
        id: "external",
        name: "External",
        status: "active",
        provider: "openai",
        external_embedding_authorized: false,
      },
    ],
    total: 2,
    limit: 20,
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function open() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <AIPlayground workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
async function choose(base: string) {
  fireEvent.change(
    await screen.findByRole("combobox", { name: "Knowledge base" }),
    { target: { value: base } },
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Search query" }), {
    target: { value: " test record " },
  });
}
it("runs keyword evidence search with a reader and no text model, then clears results on scope change", async () => {
  mocks.retrieveRagEvidence.mockResolvedValue({
    items: [
      {
        citation_id: "citation",
        text: "Visible record",
        score: 0.05,
        source: { document_id: "doc", ordinal: 1, version: 2 },
      },
    ],
  });
  open();
  expect(mocks.retrieveRagEvidence).not.toHaveBeenCalled();
  await choose("internal");
  fireEvent.click(screen.getByRole("button", { name: "Search evidence" }));
  await screen.findByText("Visible record");
  expect(mocks.retrieveRagEvidence).toHaveBeenCalledWith(
    "ws",
    {
      query: "test record",
      strategy: "keyword",
      top_k: 8,
      semantic_min_score: null,
      knowledge_base_ids: ["internal"],
    },
    expect.any(AbortSignal),
  );
  await choose("external");
  expect(screen.queryByText("Visible record")).toBeNull();
  expect(
    screen.getByRole("link", { name: "Open answer tools" }),
  ).toHaveAttribute("href", "/w/analytics/ai-playground?mode=answer");
});
it("prevents unauthorized external embeddings and keeps zero matches distinct from errors", async () => {
  mocks.retrieveRagEvidence
    .mockResolvedValueOnce({ items: [] })
    .mockRejectedValueOnce(new Error("unavailable"));
  open();
  await choose("external");
  const strategy = screen.getByRole("combobox", { name: "Search strategy" });
  const search = screen.getByRole("button", { name: "Search evidence" });
  fireEvent.change(strategy, { target: { value: "hybrid" } });
  expect(search).toBeDisabled();
  expect(mocks.retrieveRagEvidence).not.toHaveBeenCalled();
  fireEvent.change(strategy, { target: { value: "keyword" } });
  fireEvent.click(search);
  await screen.findByText("No matching evidence");
  fireEvent.click(search);
  await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
  expect(screen.queryByText("No matching evidence")).toBeNull();
});
