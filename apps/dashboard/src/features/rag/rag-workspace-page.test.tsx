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
  ragConversations: vi.fn(),
  createRagConversation: vi.fn(),
  ragConversation: vi.fn(),
  answerRagTurn: vi.fn(),
  useWorkspaceScope: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    knowledgeBases: mocks.knowledgeBases,
    ragConversations: mocks.ragConversations,
    createRagConversation: mocks.createRagConversation,
    ragConversation: mocks.ragConversation,
    answerRagTurn: mocks.answerRagTurn,
  },
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: mocks.useWorkspaceScope,
}));

import { RAGWorkspacePage } from "./rag-workspace-page";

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
      <RAGWorkspacePage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}

describe("workspace RAG workflow", () => {
  it("creates a conversation, searches selected sources, and renders cited evidence", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set(["datasets.read"]),
    });

    let conversationItems: Array<Record<string, string>> = [];
    const conversation = {
      id: "conversation-1",
      workspace_id: "workspace-1",
      title: "New conversation",
      created_at: "2026-12-09T00:00:00Z",
      updated_at: "2026-12-09T00:00:00Z",
    };
    const run = {
      id: "run-1",
      conversation_id: conversation.id,
      query: "What is the annual revenue?",
      answer: "The annual revenue was $4.2 million. [chunk-1234]",
      status: "completed",
      strategy: "hybrid",
      knowledge_base_ids: ["kb-1"],
      evidence: [
        {
          citation_id: "chunk-1234",
          text: "Annual revenue was $4.2 million.",
          score: 0.02,
          source: {
            document_id: "document-12345678",
            version: 2,
            ordinal: 2,
          },
        },
      ],
      citations: [
        {
          citation_id: "chunk-1234",
          source: {
            document_id: "document-12345678",
            version: 2,
            ordinal: 2,
          },
        },
      ],
      provider: "openai",
      model: "configured-model",
      input_tokens: 40,
      output_tokens: 20,
      error_type: null,
      created_at: "2026-12-09T00:00:00Z",
      completed_at: "2026-12-09T00:00:01Z",
    };
    let turns: Array<typeof run> = [];

    mocks.knowledgeBases.mockResolvedValue({
      items: [
        {
          id: "kb-1",
          workspace_id: "workspace-1",
          name: "Annual reports",
          status: "active",
          provider: "openai",
          model: "text-embedding-3-small",
          external_embedding_authorized: true,
        },
      ],
      total: 1,
      limit: 100,
      offset: 0,
    });
    mocks.ragConversations.mockImplementation(async () => ({
      items: conversationItems,
    }));
    mocks.createRagConversation.mockImplementation(async () => {
      conversationItems = [conversation];
      return conversation;
    });
    mocks.ragConversation.mockImplementation(async () => ({
      conversation,
      turns,
    }));
    mocks.answerRagTurn.mockImplementation(async () => {
      turns = [run];
      return run;
    });

    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start a conversation" }),
    );
    fireEvent.click(
      await screen.findByRole("checkbox", { name: /annual reports/i }),
    );
    fireEvent.change(await screen.findByLabelText("Your question"), {
      target: { value: "What is the annual revenue?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    await waitFor(() =>
      expect(mocks.answerRagTurn).toHaveBeenCalledWith(
        "workspace-1",
        "conversation-1",
        {
          query: "What is the annual revenue?",
          knowledge_base_ids: ["kb-1"],
          strategy: "hybrid",
          top_k: 8,
        },
      ),
    );
    expect(
      await screen.findByText(
        "The annual revenue was $4.2 million. [chunk-1234]",
      ),
    ).toBeVisible();
    expect(
      screen.getAllByText(/document document · version 2 · chunk 3/i),
    ).toHaveLength(2);
    fireEvent.click(screen.getByText("Retrieved evidence (1)"));
    expect(
      await screen.findByText("Annual revenue was $4.2 million."),
    ).toBeVisible();
  });
});
