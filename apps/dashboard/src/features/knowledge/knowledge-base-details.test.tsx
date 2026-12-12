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
  knowledgeBase: vi.fn(),
  knowledgeBaseDocuments: vi.fn(),
  knowledgeBaseDocumentChunks: vi.fn(),
  knowledgeBaseIndexStats: vi.fn(),
  knowledgeBaseDocumentGrants: vi.fn(),
  knowledgeBaseJobs: vi.fn(),
  knowledgeBaseUsage: vi.fn(),
  knowledgeBaseSnapshots: vi.fn(),
  createKnowledgeBaseSnapshot: vi.fn(),
  restoreKnowledgeBaseSnapshot: vi.fn(),
  updateKnowledgeBaseQuota: vi.fn(),
  updateKnowledgeBaseDocumentGrants: vi.fn(),
  searchKnowledgeBase: vi.fn(),
  workspaceMembers: vi.fn(),
  storageConnections: vi.fn(),
  uploadStorageObject: vi.fn(),
  indexKnowledgeBaseObject: vi.fn(),
  useWorkspaceScope: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    knowledgeBase: mocks.knowledgeBase,
    knowledgeBaseDocuments: mocks.knowledgeBaseDocuments,
    knowledgeBaseDocumentChunks: mocks.knowledgeBaseDocumentChunks,
    knowledgeBaseIndexStats: mocks.knowledgeBaseIndexStats,
    knowledgeBaseDocumentGrants: mocks.knowledgeBaseDocumentGrants,
    knowledgeBaseJobs: mocks.knowledgeBaseJobs,
    knowledgeBaseUsage: mocks.knowledgeBaseUsage,
    knowledgeBaseSnapshots: mocks.knowledgeBaseSnapshots,
    createKnowledgeBaseSnapshot: mocks.createKnowledgeBaseSnapshot,
    restoreKnowledgeBaseSnapshot: mocks.restoreKnowledgeBaseSnapshot,
    updateKnowledgeBaseQuota: mocks.updateKnowledgeBaseQuota,
    updateKnowledgeBaseDocumentGrants: mocks.updateKnowledgeBaseDocumentGrants,
    searchKnowledgeBase: mocks.searchKnowledgeBase,
    workspaceMembers: mocks.workspaceMembers,
    storageConnections: mocks.storageConnections,
    uploadStorageObject: mocks.uploadStorageObject,
    indexKnowledgeBaseObject: mocks.indexKnowledgeBaseObject,
  },
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: mocks.useWorkspaceScope,
}));

import { KnowledgeBaseDetails } from "./knowledge-base-details";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDetails() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <KnowledgeBaseDetails workspaceSlug="analytics" kbId="knowledge-base-1" />
    </QueryClientProvider>,
  );
}

describe("knowledge base document upload", () => {
  it("navigates accessible detail tabs and loads chunk and vector-index details", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set(["datasets.read"]),
    });
    mocks.knowledgeBase.mockResolvedValue({
      id: "knowledge-base-1",
      workspace_id: "workspace-1",
      name: "Reports",
      description: "Report knowledge",
      status: "active",
      provider: "openai",
      model: "text-embedding-3-small",
      dimension: 1536,
      external_embedding_authorized: true,
      cost_per_million_tokens_micros: 20_000,
      chunk_size: 800,
      chunk_overlap: 100,
      chunking_strategy: "fixed",
      semantic_similarity_threshold: 0.72,
      created_at: "2026-12-09T00:00:00Z",
    });
    mocks.knowledgeBaseDocuments.mockResolvedValue({
      items: [
        {
          id: "document-1",
          storage_object_id: "object-1",
          status: "completed",
          version: 1,
          chunk_count: 1,
          owner_user_id: "owner-1",
          can_manage_access: false,
        },
      ],
    });
    mocks.knowledgeBaseJobs.mockResolvedValue({ items: [] });
    mocks.knowledgeBaseUsage.mockResolvedValue({
      quota: {
        monthly_token_limit: 1_000_000,
        monthly_budget_micros: 25_000_000,
      },
      month_to_date: { estimated_input_tokens: 0, estimated_cost_micros: 0 },
      items: [],
    });
    mocks.knowledgeBaseSnapshots.mockResolvedValue({ items: [] });
    mocks.knowledgeBaseDocumentChunks.mockResolvedValue({
      items: [
        {
          id: "chunk-1",
          ordinal: 0,
          text: "A visible chunk.",
          source_start: 0,
          source_end: 16,
        },
      ],
    });
    mocks.knowledgeBaseIndexStats.mockResolvedValue({
      provider: "openai",
      model: "text-embedding-3-small",
      dimension: 1536,
      point_count: 1,
    });
    mocks.storageConnections.mockResolvedValue([]);

    renderDetails();
    const tabs = await screen.findAllByRole("tab");
    expect(tabs).toHaveLength(4);
    fireEvent.keyDown(screen.getByRole("tab", { name: "Overview" }), {
      key: "ArrowRight",
    });
    expect(screen.getByRole("tab", { name: "Embeddings" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    fireEvent.click(screen.getByRole("tab", { name: "Chunks" }));
    expect(await screen.findByText("A visible chunk.")).toBeInTheDocument();
    expect(mocks.knowledgeBaseDocumentChunks).toHaveBeenCalledWith(
      "workspace-1",
      "knowledge-base-1",
      "document-1",
      expect.any(AbortSignal),
    );

    fireEvent.click(screen.getByRole("tab", { name: "Vector index" }));
    expect(
      await screen.findByText("1", { selector: "dd" }),
    ).toBeInTheDocument();
    expect(mocks.knowledgeBaseIndexStats).toHaveBeenCalledWith(
      "workspace-1",
      "knowledge-base-1",
      expect.any(AbortSignal),
    );
  });

  it("uploads a real file and immediately queues indexing", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set(["datasets.read", "datasets.create"]),
    });
    mocks.knowledgeBase.mockResolvedValue({
      id: "knowledge-base-1",
      workspace_id: "workspace-1",
      name: "Reports",
      description: "Report knowledge",
      status: "active",
      provider: "ollama",
      model: "nomic-embed-text",
      dimension: 768,
      external_embedding_authorized: false,
      cost_per_million_tokens_micros: 0,
      chunk_size: 800,
      chunk_overlap: 100,
      chunking_strategy: "fixed",
      semantic_similarity_threshold: 0.72,
      created_at: "2026-12-09T00:00:00Z",
    });
    mocks.knowledgeBaseDocuments.mockResolvedValue({ items: [] });
    mocks.knowledgeBaseJobs.mockResolvedValue({ items: [] });
    mocks.knowledgeBaseUsage.mockResolvedValue({
      quota: {
        monthly_token_limit: 1_000_000,
        monthly_budget_micros: 25_000_000,
      },
      month_to_date: { estimated_input_tokens: 0, estimated_cost_micros: 0 },
      items: [],
    });
    mocks.knowledgeBaseSnapshots.mockResolvedValue({ items: [] });
    mocks.searchKnowledgeBase.mockResolvedValue({ items: [] });
    mocks.storageConnections.mockResolvedValue([
      {
        id: "connection-1",
        name: "Documents",
        status: "configured",
        write_enabled: true,
      },
    ]);
    mocks.uploadStorageObject.mockResolvedValue({
      id: "storage-object-1",
      object_key: "workspaces/workspace-1/documents/report.pdf",
      checksum_sha256: "a".repeat(64),
      byte_size: 4,
    });
    mocks.indexKnowledgeBaseObject.mockResolvedValue({
      job_id: "job-1",
      status: "pending",
    });

    renderDetails();
    const file = new File(["test"], "report.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(file, "arrayBuffer", {
      value: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3, 4]).buffer),
    });

    const fileInput = await screen.findByLabelText("Upload a document");
    fireEvent.change(fileInput, { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText("Storage connection"), {
      target: { value: "connection-1" },
    });
    const llmConsent = screen.getByRole("checkbox", {
      name: /configured external language model/i,
    });
    expect(llmConsent).not.toBeChecked();
    fireEvent.click(llmConsent);
    fireEvent.click(screen.getByRole("button", { name: "Upload and index" }));

    await waitFor(() =>
      expect(mocks.uploadStorageObject).toHaveBeenCalledWith(
        "workspace-1",
        expect.objectContaining({
          connection_id: "connection-1",
          layer: "documents",
          filename: "report.pdf",
          content_type: "application/pdf",
          external_embedding_allowed: false,
          external_llm_allowed: true,
        }),
      ),
    );
    await waitFor(() =>
      expect(mocks.indexKnowledgeBaseObject).toHaveBeenCalledWith(
        "workspace-1",
        "knowledge-base-1",
        "storage-object-1",
      ),
    );
  });

  it("saves explicit grants for a manageable document", async () => {
    mocks.useWorkspaceScope.mockReturnValue({
      workspace: { id: "workspace-1" },
      permissions: new Set([
        "datasets.read",
        "datasets.update",
        "members.read",
        "members.update",
      ]),
    });
    mocks.knowledgeBase.mockResolvedValue({
      id: "knowledge-base-1",
      workspace_id: "workspace-1",
      name: "Reports",
      description: "Report knowledge",
      status: "active",
      provider: "ollama",
      model: "nomic-embed-text",
      dimension: 768,
      external_embedding_authorized: false,
      cost_per_million_tokens_micros: 0,
      chunk_size: 800,
      chunk_overlap: 100,
      chunking_strategy: "fixed",
      semantic_similarity_threshold: 0.72,
      created_at: "2026-12-09T00:00:00Z",
    });
    mocks.knowledgeBaseDocuments.mockResolvedValue({
      items: [
        {
          id: "document-1",
          storage_object_id: "object-1",
          status: "completed",
          version: 1,
          chunk_count: 1,
          owner_user_id: "owner-1",
          can_manage_access: true,
        },
      ],
    });
    mocks.knowledgeBaseDocumentGrants.mockResolvedValue({
      owner_user_id: "owner-1",
      user_ids: [],
    });
    mocks.workspaceMembers.mockResolvedValue([
      {
        id: "membership-1",
        user_id: "member-1",
        email: "member@example.test",
        display_name: "Workspace member",
        role_key: "analyst",
        status: "active",
        joined_at: "2026-12-09T00:00:00Z",
        suspended_at: null,
        authorization_version: 1,
      },
    ]);
    mocks.knowledgeBaseJobs.mockResolvedValue({ items: [] });
    mocks.knowledgeBaseUsage.mockResolvedValue({
      quota: {
        monthly_token_limit: 1_000_000,
        monthly_budget_micros: 25_000_000,
      },
      month_to_date: { estimated_input_tokens: 0, estimated_cost_micros: 0 },
      items: [],
    });
    mocks.knowledgeBaseSnapshots.mockResolvedValue({ items: [] });
    mocks.searchKnowledgeBase.mockResolvedValue({ items: [] });
    mocks.storageConnections.mockResolvedValue([]);
    mocks.updateKnowledgeBaseDocumentGrants.mockResolvedValue({
      owner_user_id: "owner-1",
      user_ids: ["member-1"],
    });

    renderDetails();
    const selection = await screen.findByLabelText(
      "Users with access to this document",
    );
    fireEvent.change(selection, { target: { value: "member-1" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Save document access" }),
    );

    await waitFor(() =>
      expect(mocks.updateKnowledgeBaseDocumentGrants).toHaveBeenCalledWith(
        "workspace-1",
        "knowledge-base-1",
        "document-1",
        ["member-1"],
      ),
    );
  });
});
