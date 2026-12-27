import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ragConversations: vi.fn(),
  ragConversation: vi.fn(),
  scope: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ api: mocks }));
vi.mock("../workspaces/hooks", () => ({ useWorkspaceScope: mocks.scope }));

import { ConversationsPage } from "./conversations-page";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("only fetches a selected transcript and renders a safe resume link and unavailable-source state", async () => {
  const saved = {
    id: "11111111-0000-0000-0000-000000000000",
    title: "Dispatch leads",
    updated_at: "2026-12-22T08:00:00Z",
  };
  mocks.scope.mockReturnValue({
    workspace: { id: "ws", slug: "analytics" },
    workspaceQuery: {},
    accessQuery: {},
    permissions: new Set(["datasets.read"]),
  });
  mocks.ragConversations.mockResolvedValue({ items: [saved] });
  mocks.ragConversation.mockResolvedValue({
    conversation: saved,
    turns: [
      {
        id: "turn",
        query: "What needs a handoff?",
        status: "completed",
        answer: null,
        error_type: "history_sources_unavailable",
        evidence: [],
        created_at: saved.updated_at,
      },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConversationsPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
  const thread = await screen.findByRole("button", { name: /Dispatch leads/ });
  expect(mocks.ragConversation).not.toHaveBeenCalled();
  fireEvent.click(thread);
  expect(await screen.findByText("Sources no longer available")).toBeVisible();
  expect(mocks.ragConversation).toHaveBeenCalledWith(
    "ws",
    saved.id,
    expect.any(AbortSignal),
  );
  expect(
    screen.getByRole("link", { name: "Continue in playground" }),
  ).toHaveAttribute(
    "href",
    `/w/analytics/ai-playground?mode=answer&conversation=${saved.id}`,
  );
  fireEvent.change(
    screen.getByRole("searchbox", { name: /filter by title/i }),
    { target: { value: "other" } },
  );
  expect(screen.getByText("No matching conversation")).toBeVisible();
  expect(screen.queryByText("Sources no longer available")).toBeNull();
});
