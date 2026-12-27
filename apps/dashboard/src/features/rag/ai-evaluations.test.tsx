import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ragEvaluationSets: vi.fn(),
  ragEvaluationRuns: vi.fn(),
  scope: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ api: mocks }));
vi.mock("../workspaces/hooks", () => ({ useWorkspaceScope: mocks.scope }));

import { AIEvaluations } from "./ai-evaluations";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("shows stored metrics including zero to a reader without offering mutation controls", async () => {
  mocks.scope.mockReturnValue({
    workspace: { id: "ws", slug: "analytics" },
    workspaceQuery: {},
    accessQuery: {},
    permissions: new Set(["datasets.read"]),
  });
  mocks.ragEvaluationSets.mockResolvedValue({
    items: [
      {
        id: "set",
        name: "Ledger retrieval",
        revision: 2,
        cases: [{ query: "proof", expected_document_ids: ["document"] }],
      },
    ],
  });
  mocks.ragEvaluationRuns.mockResolvedValue({
    items: [
      {
        id: "run",
        status: "completed",
        strategy: "keyword",
        top_k: 4,
        created_at: "2026-12-22T09:00:00Z",
        metrics: { precision_at_k: 0, recall_at_k: 0, mean_reciprocal_rank: 0 },
        results: [],
      },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AIEvaluations workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
  const set = await screen.findByRole("button", { name: /Ledger retrieval/ });
  expect(mocks.ragEvaluationRuns).not.toHaveBeenCalled();
  fireEvent.click(set);
  expect(await screen.findAllByText("0.0%")).toHaveLength(2);
  expect(screen.getByText("0.000")).toBeVisible();
  expect(
    screen.queryByRole("button", {
      name: /new set|run evaluation|edit set|delete set/i,
    }),
  ).toBeNull();
});
