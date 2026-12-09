import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockApi = vi.hoisted(() => ({
  storageConnections: vi.fn().mockResolvedValue([]),
  storageOverview: vi.fn().mockResolvedValue({
    used_bytes: 12,
    reserved_bytes: 0,
    available_bytes: 1000,
    quota_bytes: 1000,
    object_count: 1,
    connection_count: 0,
  }),
  storageObjects: vi.fn().mockResolvedValue({
    data: [
      {
        id: "object-id",
        connection_id: "connection-id",
        object_key: "workspaces/workspace-id/documents/file.txt",
        storage_layer: "documents",
        content_type: "text/plain",
        byte_size: 12,
        checksum_sha256: "a".repeat(64),
        status: "committed",
        created_at: "2026-12-08T00:00:00Z",
      },
    ],
    pagination: { page: 1, page_size: 25, total_items: 1, total_pages: 1 },
  }),
  storageHolds: vi.fn().mockResolvedValue([]),
  placeStorageHold: vi.fn().mockResolvedValue({
    id: "hold-id",
    object_id: "object-id",
    status: "active",
    reason: "Preserve for review",
    created_at: "2026-12-08T00:00:00Z",
    release_reason: null,
    released_at: null,
  }),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-id", name: "Workspace", slug: "workspace" },
    workspaceQuery: { isPending: false, isError: false },
    accessQuery: { isPending: false, isError: false },
    permissions: new Set(["storage.connections.read", "storage.holds.manage"]),
  }),
}));

import { StoragePage } from "./storage-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("storage holds", () => {
  it("submits a reason for a selected object through the API", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <StoragePage workspaceSlug="workspace" />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Manage holds" }),
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Reason for new hold" }),
      {
        target: { value: "Preserve for review" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Place hold" }));

    await waitFor(
      () =>
        expect(mockApi.placeStorageHold).toHaveBeenCalledWith(
          "workspace-id",
          "object-id",
          "Preserve for review",
        ),
      { timeout: 10_000 },
    );
  }, 15_000);
});
